import { Controller, Get, Logger, Param, HttpStatus, Query, Req, Res, StreamableFile, NotFoundException, Optional } from '@nestjs/common';
import { Response } from 'express';
import * as fs from 'fs/promises';
import * as path from 'path';
import { ApiTags, ApiOkResponse, ApiParam, ApiQuery, ApiResponse } from '@nestjs/swagger';
import { ApiV1, RawHttpResponse } from '../../../common/decorators/api-v1.decorator';
import { ApiV1Exception } from '../../../common/exceptions/api-v1.exception';
import { OptionalAuth } from '../../../common/decorators/public.decorator';
import { RateLimit } from '../../../common/decorators/rate-limit.decorator';
import { assertSafeRedirectUrl } from '../../../common/utils/safe-url.util';
import { attachmentContentDisposition } from '../../../common/utils/content-disposition.util';
import { OAuthOptionalProtected } from '../../../common/decorators/oauth-protected.decorator';
import { ResourcePreviewService } from '../resource-preview.service';
import { CapabilitiesService } from '../../capabilities/capabilities.service';
import { ResourceReadAdapterService, V1ResourceDto } from '../resource-read-adapter.service';
import { V1ResourceDetail, V1ResourceManifest } from './resources-v1.dto';
import { RESOURCE_KINDS } from '../resource-kind-registry';
import { ResourceCategoryService } from '../resource-categories.service';
import { DownloadGrantService } from '../../downloads/download-grant.service';
import { DownloadPolicyService } from '../../downloads/download-policy.service';
import { DownloadEventsService } from '../../downloads/download-events.service';
import { observeStreamCompletion } from '@common/utils/stream-completion.util';
import { createRangeReadStream, resolveFileRangeHeaders } from '@common/utils/byte-range.util';
import { getClientIp } from '@common/utils/client-context.util';
import { downloadActorKey } from '@common/utils/download-actor.util';
import { ResourceFileProviderService } from '../resource-file-provider.service';

/**
 * V1 Resource read endpoints.
 *
 * These endpoints use the V1 transport contract ({ data, meta } envelope)
 * and are gated by the `feature_resources_v1_read_enabled` Settings flag.
 * When the flag is off, requests return a RESOURCE_V1_DISABLED error.
 *
 * Public clients resolve resources by public_id. Numeric database IDs are not
 * part of the external contract.
 */
@ApiV1()
@ApiTags('v1-resources')
@Controller('v1/resources')
export class ResourcesV1Controller {
  private readonly logger = new Logger(ResourcesV1Controller.name);
  private downloadEventsMissingWarned = false;

  constructor(
    private readonly capabilitiesService: CapabilitiesService,
    private readonly resourceReadAdapter: ResourceReadAdapterService,
    @Optional() private readonly resourcePreviewService?: ResourcePreviewService,
    @Optional() private readonly categoryService?: ResourceCategoryService,
    @Optional() private readonly downloadGrantService?: DownloadGrantService,
    @Optional() private readonly downloadPolicyService?: DownloadPolicyService,
    @Optional() private readonly fileProvider?: ResourceFileProviderService,
    @Optional() private readonly downloadEvents?: DownloadEventsService,
  ) {}

  @Get()
  @OptionalAuth()
  @OAuthOptionalProtected('resource.read')
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20, description: '每页返回数量。' })
  @ApiQuery({ name: 'offset', required: false, type: Number, example: 0, description: '列表起始偏移量。' })
  @ApiQuery({ name: 'q', required: false, type: String, example: 'schematic', description: '按资源名称或描述搜索。' })
  @ApiOkResponse({ description: 'Public resource list' })
  async listResources(@Query('limit') limit?: string, @Query('offset') offset?: string, @Query('q') query?: string) {
    await this.assertEnabled();
    return this.resourceReadAdapter.listResourcesV1({ limit: Number(limit) || 20, offset: Number(offset) || 0, search: query });
  }

  @Get('kinds')
  @OptionalAuth()
  @OAuthOptionalProtected('resource.read')
  @ApiOkResponse({ description: 'Canonical resource_kind registry shared with the web resource center.' })
  async listKinds() {
    await this.assertEnabled();
    return RESOURCE_KINDS;
  }

  @Get('topics')
  @OptionalAuth()
  @OAuthOptionalProtected('resource.read')
  @ApiOkResponse({ description: 'Active topic/use categories. These are a secondary filter and do not replace resource_kind.' })
  async listTopics() {
    await this.assertEnabled();
    return this.categoryService?.getPublicCategories() || [];
  }

  @Get(':id/manifest')
  @OptionalAuth()
  @OAuthOptionalProtected('resource.read')
  @ApiParam({ name: 'id', type: 'string' })
  @ApiOkResponse({ description: 'Launcher and in-game resource manifest' })
  async getManifest(@Param('id') id: string): Promise<V1ResourceManifest> {
    await this.assertEnabled();
    const manifest = await this.resourceReadAdapter.getManifestByPublicId(id);
    if (!manifest) throw new ApiV1Exception('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND, 'RESOURCE_NOT_FOUND', false);
    return manifest;
  }

  @Get(':id/preview')
  @RawHttpResponse()
  @OptionalAuth()
  @OAuthOptionalProtected('resource.read')
  async getPreview(@Param('id') id: string, @Res() res: Response) {
    await this.assertEnabled();
    const resource = await this.resourceReadAdapter.getPublicResourceEntityByPublicId(id);
    const resUrl = resource && this.resourcePreviewService ? await this.resourcePreviewService.getResPreviewUrl(resource) : null;
    if (resUrl) return res.redirect(302, resUrl);
    const preview = resource && this.resourcePreviewService ? await this.resourcePreviewService.readPreview(resource) : null;
    if (!preview) throw new NotFoundException('预览尚未生成');
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.send(preview);
  }

  @Get(':resourceId/versions/:versionId/files/:fileId/download')
  @RawHttpResponse()
  @OptionalAuth()
  @OAuthOptionalProtected('resource.download')
  @RateLimit({ max: 60, window: 60 })
  async downloadFile(
    @Param('resourceId') resourceId: string,
    @Param('versionId') versionId: string,
    @Param('fileId') fileId: string,
    @Res({ passthrough: true }) res: Response,
    @Req() req: any,
  ) {
    await this.assertEnabled();
    const caps = await this.capabilitiesService.getCapabilities();
    if (!caps.resources.download) throw new ApiV1Exception('FEATURE_DISABLED', HttpStatus.FORBIDDEN, 'FEATURE_DISABLED', false);
    const target = await this.resourceReadAdapter.getPublicFileByPublicIds(resourceId, versionId, fileId, req?.user);
    // The read adapter only returns an unpublished version to an authorized
    // resource manager. RES keeps those bytes privately bound and marks the
    // file `pending` until review. Allow that authorized private download while
    // keeping public/published downloads restricted to `available` files.
    const authorizedPending = target?.version.status !== 'published' && target?.file.availability_status === 'pending';
    if (!target || (target.file.availability_status !== 'available' && !authorizedPending)) {
      throw new NotFoundException('文件不存在或暂不可用');
    }
    await this.downloadPolicyService?.assertDownloadAuthentication(target.resource.resource_kind, req?.user);

    const providerTarget = this.fileProvider ? await this.fileProvider.getDownloadTarget(target.file, { private: !['approved', 'published'].includes(target.resource.status) || Number(target.resource.is_public) !== 1 || target.resource.visibility === 'private' || target.version.status !== 'published' }) : null;
    const redirectUrl = providerTarget?.kind === 'redirect' ? providerTarget.url : target.file.external_url || (
      ['external', 'mfl'].includes(target.file.delivery_mode) && target.file.storage_key?.startsWith('http')
        ? target.file.storage_key
        : null
    );
    if (redirectUrl) {
      assertSafeRedirectUrl(redirectUrl);
      await this.recordDownloadGrant(target, req);
      return res.redirect(redirectUrl);
    }

    if (!providerTarget && !target.file.storage_key) throw new NotFoundException('文件存储地址不存在');
    const filePath = providerTarget?.kind === 'managed' ? providerTarget.path : path.resolve(target.file.storage_key!);
    let fileInfo: Awaited<ReturnType<typeof fs.stat>>;
    try {
      fileInfo = await fs.stat(filePath);
    } catch {
      throw new NotFoundException('文件不存在');
    }
    if (!fileInfo.isFile()) throw new NotFoundException('文件不存在');

    const rangeResponse = resolveFileRangeHeaders({
      size: fileInfo.size,
      mtime: fileInfo.mtime,
      contentHash: target.file.content_hash,
      range: req?.headers?.range,
    });
    if (rangeResponse.status === 416) {
      // Unsatisfiable range: answer 416 without recording a grant or opening
      // the file. Returning undefined lets Nest send an empty body.
      res.status(416);
      res.set(rangeResponse.headers);
      return undefined;
    }

    await this.recordDownloadGrant(target, req);
    res.set({
      'Content-Type': target.file.mime_type || 'application/octet-stream',
      'Content-Disposition': attachmentContentDisposition(target.file.original_filename || target.file.display_name || 'file'),
      ...rangeResponse.headers,
    });
    if (rangeResponse.status === 206) res.status(206);
    const stream = createRangeReadStream(filePath, rangeResponse.range);
    if (this.downloadEvents) {
      // The shared util keeps this identity identical to the grant ledger's, so
      // one anonymous visitor downloading one file through two routes counts once.
      const actorKey = downloadActorKey(req?.user?.id, getClientIp(req), req?.headers?.['user-agent']);
      observeStreamCompletion(stream, res, (event) => {
        if (event !== 'completed') return;
        void this.downloadEvents!.recordCompletion({
          event_type: 'completed', resource_id: target.resource.id, version_id: target.version.id,
          file_id: target.file.id, user_id: Number(req?.user?.id) || null, client_type: 'public-v1',
          client_version: String(req?.headers?.['x-client-version'] || '').slice(0, 80) || null,
          platform: String(req?.headers?.['x-platform'] || '').slice(0, 40) || null,
          backend: String(target.file.storage_backend || target.file.delivery_mode || 'managed').slice(0, 32),
          created_at: new Date(),
        }, actorKey).catch((error) => this.logger.warn(`Download completion persistence failed: ${(error as Error).message}`));
      });
    } else {
      this.warnDownloadEventsUnavailable();
    }
    return new StreamableFile(stream);
  }

  private async recordDownloadGrant(target: { resource: any; version: any; file: any }, req: any): Promise<void> {
    if (!this.downloadGrantService) {
      await this.resourceReadAdapter.incrementDownload(target.resource.id);
      return;
    }
    const userId = Number(req?.user?.id);
    const actorKey = downloadActorKey(userId, getClientIp(req), req?.headers?.['user-agent']);
    await this.downloadGrantService.recordGrant({
      resourceId: target.resource.id,
      versionId: target.version.id,
      fileId: target.file.id,
      grantedAt: new Date(),
      userId: Number.isInteger(userId) && userId > 0 ? userId : null,
      clientType: 'public-v1',
      clientVersion: String(req?.headers?.['x-client-version'] || '').slice(0, 80) || null,
      platform: String(req?.headers?.['x-platform'] || '').slice(0, 40) || null,
      backend: String(target.file.storage_backend || target.file.delivery_mode || 'managed').slice(0, 32),
    }, actorKey);
  }

  @Get(':id')
  @OptionalAuth()
  @OAuthOptionalProtected('resource.read')
  @ApiParam({ name: 'id', type: 'string' })
  @ApiOkResponse({ description: 'Resource detail' })
  @ApiResponse({ status: HttpStatus.MOVED_PERMANENTLY, description: 'Merged resource; Location points to the canonical resource and the response data contains its public ID.', schema: { type: 'object', properties: { data: { type: 'object', properties: { merged: { type: 'boolean' }, canonical_public_id: { type: 'string' }, redirect_url: { type: 'string' } } }, meta: { type: 'object' } } } })
  async getResource(@Param('id') id: string, @Res({ passthrough: true }) res?: Response): Promise<V1ResourceDetail | { merged: true; canonical_public_id: string; redirect_url: string }> {
    await this.assertEnabled();

    const resource = await this.resourceReadAdapter.getResourceByPublicId(id);
    if (!resource) {
      const canonicalPublicId = await (this.resourceReadAdapter as any).getMergedCanonicalPublicId?.(id);
      if (canonicalPublicId) {
        const redirectUrl = `/api/v1/resources/${canonicalPublicId}`;
        res?.status(HttpStatus.MOVED_PERMANENTLY);
        res?.setHeader('Location', redirectUrl);
        return { merged: true, canonical_public_id: canonicalPublicId, redirect_url: redirectUrl };
      }
      throw new ApiV1Exception('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND, 'RESOURCE_NOT_FOUND',
        false,
      );
    }

    return this.toDetailDto(resource);
  }

  private warnDownloadEventsUnavailable(): void {
    if (this.downloadEventsMissingWarned) return;
    this.downloadEventsMissingWarned = true;
    this.logger.warn('DownloadEventsService is not injected; completed public-v1 download events will not be recorded');
  }

  private async assertEnabled(): Promise<void> {
    const caps = await this.capabilitiesService.getCapabilities();
    if (!caps.resource_read) throw new ApiV1Exception('RESOURCE_V1_DISABLED', HttpStatus.FORBIDDEN, 'RESOURCE_V1_DISABLED', false);
  }

  private toDetailDto(dto: V1ResourceDto): V1ResourceDetail {
    return {
      public_id: dto.public_id || '',
      title: dto.title,
      summary: dto.summary,
      content: dto.content,
      content_format: 'tiptap_json',
      content_schema_version: dto.content_schema_version || 2,
      content_json: dto.content_json,
      content_html: dto.content_html,
      content_text: dto.content_text,
      resource_kind: dto.resource_kind || 'other',
      visibility: dto.visibility,
      metadata: dto.metadata,
      latest_version: dto.latest_version ? {
        public_id: dto.latest_version.public_id || '',
        version: dto.latest_version.version,
        display_version: dto.latest_version.display_version,
        status: dto.latest_version.status,
        is_legacy_root_release: dto.latest_version.is_legacy_root_release,
        file_count: dto.latest_version.files.length,
      } : null,
      attributions: dto.attributions.map(a => ({
        id: a.id,
        role: a.role,
        subject_type: a.subject_type,
        display_name: a.display_name,
      })),
      download_count: dto.download_count,
    };
  }
}
