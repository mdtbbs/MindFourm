import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Resource } from '@entities/resource.entity';
import { ResourceVersion } from '@entities/resource-version.entity';
import { isValidDeliveryIntegrityCombo } from './resource-aggregate.types';
import {
  LATEST_PUBLISHED_VERSION_ORDER_OBJECT,
  selectLatestPublishedVersion,
  type LatestPublishedVersionCandidate,
} from './resource-latest-version.util';

/**
 * Resource Aggregate Service.
 *
 * Owns cross-entity business rules for the Resource aggregate:
 * - Version selection (choosing newest published version after withdraw)
 * - File integrity validation
 *
 * No controller reads the new schema through this service yet.
 * It is internal infrastructure for later V1 read endpoints.
 */
@Injectable()
export class ResourceAggregateService {
  private readonly logger = new Logger(ResourceAggregateService.name);

  constructor(
    @InjectRepository(Resource)
    private readonly resourceRepo: Repository<Resource>,
    @InjectRepository(ResourceVersion)
    private readonly versionRepo: Repository<ResourceVersion>,
  ) {}

  /**
   * Choose the latest published version for a resource.
   *
   * Used when the current latest_published_version is withdrawn, deleted or
   * archived. Returns null when no published version exists. Selection uses
   * the shared canonical order (`resource-latest-version.util`):
   * recommended DESC, COALESCE(published_at, created_at) DESC, revision DESC,
   * id DESC — the same selector V2 and the list filters use, so refreshing
   * the pointer can never pick a version the public readers disagree with.
   */
  async resolveLatestPublishedVersion(
    resourceId: number,
    executor?: { query(sql: string, parameters?: unknown[]): Promise<any> },
  ): Promise<ResourceVersion | null> {
    let versions: ResourceVersion[];
    if (executor) {
      const rows = await executor.query(
        `SELECT * FROM resource_versions WHERE resource_id = ? AND status = 'published'`,
        [resourceId],
      ) as ResourceVersion[];
      versions = Array.isArray(rows) ? rows : [];
    } else {
      versions = await this.versionRepo.find({
        where: { resource_id: resourceId, status: 'published' as any },
        order: LATEST_PUBLISHED_VERSION_ORDER_OBJECT,
      });
    }
    return selectLatestPublishedVersion<ResourceVersion, { latest_published_version_id?: number | null }>(
      {},
      versions as Array<ResourceVersion & LatestPublishedVersionCandidate>,
    ) as ResourceVersion | null;
  }

  /**
   * Update the resource's latest_published_version_id to match the current
   * latest published version. Called after a version is withdrawn, archived
   * or deleted.
   *
   * Returns the new latest version (or null if none remain).
   */
  async refreshLatestPublishedVersion(
    resourceId: number,
    executor?: {
      query(sql: string, parameters?: unknown[]): Promise<any>;
      update(target: unknown, criteria: unknown, partial: unknown): Promise<unknown>;
    },
  ): Promise<ResourceVersion | null> {
    const latest = await this.resolveLatestPublishedVersion(resourceId, executor);
    const pointer = (latest?.id ?? null) as any;

    if (executor) {
      await executor.update(Resource, { id: resourceId }, { latest_published_version_id: pointer });
    } else {
      await this.resourceRepo.update(resourceId, {
        latest_published_version_id: pointer,
      });
    }

    return latest;
  }

  /**
   * Validate that a delivery_mode + integrity_status combination is valid.
   *
   * Returns true if the combination is allowed by the policy matrix.
   * Logs a warning for invalid combinations.
   */
  validateFileIntegrity(deliveryMode: string, integrityStatus: string): boolean {
    const valid = isValidDeliveryIntegrityCombo(deliveryMode, integrityStatus);
    if (!valid) {
      this.logger.warn(
        `Invalid delivery/integrity combination: delivery_mode=${deliveryMode}, integrity_status=${integrityStatus}`,
      );
    }
    return valid;
  }
}
