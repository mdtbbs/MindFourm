import 'reflect-metadata';
import { HttpStatus } from '@nestjs/common';
import { API_V1_CONTRACT } from '../../../common/decorators/api-v1.decorator';
import { ResourcesV1Controller } from './resources-v1.controller';

describe('ResourcesV1Controller', () => {
  it('is marked as a V1 controller', () => {
    expect(Reflect.getMetadata(API_V1_CONTRACT, ResourcesV1Controller)).toBe(true);
  });

  it('returns RESOURCE_V1_DISABLED when capability is off', async () => {
    const capabilities = { getCapabilities: jest.fn().mockResolvedValue({ resource_read: false }) };
    const adapter = { getResourceByPublicId: jest.fn() };
    const controller = new ResourcesV1Controller(capabilities as any, adapter as any);

    await expect(controller.getResource('resource-id')).rejects.toThrow();

    try {
      await controller.getResource('resource-id');
    } catch (e: any) {
      expect(e.getStatus()).toBe(HttpStatus.FORBIDDEN);
      expect(e.code).toBe('RESOURCE_V1_DISABLED');
    }
  });

  it('returns RESOURCE_NOT_FOUND when adapter returns null', async () => {
    const capabilities = { getCapabilities: jest.fn().mockResolvedValue({ resource_read: true }) };
    const adapter = { getResourceByPublicId: jest.fn().mockResolvedValue(null) };
    const controller = new ResourcesV1Controller(capabilities as any, adapter as any);

    try {
      await controller.getResource('missing-resource');
    } catch (e: any) {
      expect(e.getStatus()).toBe(HttpStatus.NOT_FOUND);
      expect(e.code).toBe('RESOURCE_NOT_FOUND');
    }
  });

  it('returns a V1ResourceDetail when resource is found', async () => {
    const capabilities = { getCapabilities: jest.fn().mockResolvedValue({ resource_read: true }) };
    const adapter = {
      getResourceByPublicId: jest.fn().mockResolvedValue({
        public_id: 'abc', id: 1, title: 'Test', summary: 'A summary',
        resource_kind: 'mod', visibility: 'public', metadata: { schema_version: 1, tags: [], supported_versions: [], compatibility: [], preview: { url: null, status: 'none' } }, download_count: 42,
        latest_version: {
          public_id: 'ver', id: 10, version: '1.0', display_version: '1.0',
          status: 'published', is_legacy_root_release: true,
          files: [{ public_id: 'f1', id: 1, role: 'primary' }],
        },
        attributions: [{ id: 1, role: 'submitter', subject_type: 'local_user', display_name: null, user_id: 42 }],
      }),
    };
    const controller = new ResourcesV1Controller(capabilities as any, adapter as any);

    const result = await controller.getResource('resource-id');

    expect(result.public_id).toBe('abc');
    expect(result.title).toBe('Test');
    expect(result.latest_version).not.toBeNull();
    expect(result.latest_version!.file_count).toBe(1);
    expect(result.attributions).toHaveLength(1);
    expect(result.download_count).toBe(42);
  });

  it('redirects merged public IDs to their canonical V1 resource', async () => {
    const capabilities = { getCapabilities: jest.fn().mockResolvedValue({ resource_read: true }) };
    const adapter = {
      getResourceByPublicId: jest.fn().mockResolvedValue(null),
      getMergedCanonicalPublicId: jest.fn().mockResolvedValue('canonical-id'),
    };
    const response = { status: jest.fn(), setHeader: jest.fn() };
    const controller = new ResourcesV1Controller(capabilities as any, adapter as any);

    await expect(controller.getResource('old-id', response as any)).resolves.toEqual({
      merged: true,
      canonical_public_id: 'canonical-id',
      redirect_url: '/api/v1/resources/canonical-id',
    });
    expect(response.status).toHaveBeenCalledWith(HttpStatus.MOVED_PERMANENTLY);
    expect(response.setHeader).toHaveBeenCalledWith('Location', '/api/v1/resources/canonical-id');
  });

  it('lists public resources through the same capability gate', async () => {
    const capabilities = { getCapabilities: jest.fn().mockResolvedValue({ resource_read: true }) };
    const adapter = { listResourcesV1: jest.fn().mockResolvedValue({ items: [{ public_id: 'resource-2', title: 'Mod' }], pagination: { limit: 20, offset: 0, next_offset: null, has_more: false } }) };
    const controller = new ResourcesV1Controller(capabilities as any, adapter as any);

    await expect(controller.listResources('20', '0', 'mod')).resolves.toMatchObject({ items: [{ public_id: 'resource-2', title: 'Mod' }] });
    expect(adapter.listResourcesV1).toHaveBeenCalledWith({ limit: 20, offset: 0, search: 'mod' });
  });

  it('records V1 file downloads through the shared download grant ledger', async () => {
    const capabilities = { getCapabilities: jest.fn().mockResolvedValue({ resource_read: true, resources: { download: true } }) };
    const adapter = {
      getPublicFileByPublicIds: jest.fn().mockResolvedValue({
        resource: { id: 7 }, version: { id: 12 },
        file: { id: 30, availability_status: 'available', delivery_mode: 'external', external_url: 'https://cdn.example.org/mod.jar' },
      }),
      incrementDownload: jest.fn(),
    };
    const downloadGrant = { recordGrant: jest.fn().mockResolvedValue(true) };
    const controller = new ResourcesV1Controller(capabilities as any, adapter as any, undefined, undefined, downloadGrant as any);
    const response = { redirect: jest.fn() };

    await controller.downloadFile('resource-public-id', 'version-public-id', 'file-public-id', response as any, {
      user: { id: 22 },
      headers: { 'user-agent': 'Example launcher', 'x-client-version': '2.1.0', 'x-platform': 'linux' },
    });

    expect(downloadGrant.recordGrant).toHaveBeenCalledWith(expect.objectContaining({
      resourceId: 7,
      versionId: 12,
      fileId: 30,
      userId: 22,
      clientType: 'public-v1',
      clientVersion: '2.1.0',
      platform: 'linux',
      backend: 'external',
    }), 'user:22');
    expect(adapter.incrementDownload).not.toHaveBeenCalled();
    expect(response.redirect).toHaveBeenCalledWith('https://cdn.example.org/mod.jar');
  });

  it('records a RES download grant and redirects without reading file bytes', async () => {
    const capabilities = { getCapabilities: jest.fn().mockResolvedValue({ resource_read: true, resources: { download: true } }) };
    const adapter = { getPublicFileByPublicIds: jest.fn().mockResolvedValue({
      resource: { id: 7, status: 'approved', is_public: 1 }, version: { id: 12, status: 'published' },
      file: { id: 30, storage_backend: 'res', availability_status: 'available' },
    }) };
    const grants = { recordGrant: jest.fn().mockResolvedValue(true) };
    const provider = { getDownloadTarget: jest.fn().mockResolvedValue({ kind: 'redirect', url: 'https://res.example/o/object/file.msav' }) };
    const controller = new ResourcesV1Controller(capabilities as any, adapter as any, undefined, undefined, grants as any, undefined, provider as any);
    const response = { redirect: jest.fn() };

    await controller.downloadFile('resource', 'version', 'file', response as any, { headers: {}, user: { id: 22 } });

    expect(provider.getDownloadTarget).toHaveBeenCalledWith(expect.objectContaining({ storage_backend: 'res' }), { private: false });
    expect(grants.recordGrant).toHaveBeenCalledWith(expect.objectContaining({ backend: 'res', fileId: 30 }), 'user:22');
    expect(response.redirect).toHaveBeenCalledWith('https://res.example/o/object/file.msav');
  });

  it('requests a signed target for an authorized private published RES file', async () => {
    const caps = { getCapabilities: jest.fn().mockResolvedValue({ resource_read: true, resources: { download: true } }) };
    const target = { resource: { id: 7, status: 'approved', is_public: 0 }, version: { id: 12, status: 'published' },
      file: { id: 30, storage_backend: 'res', availability_status: 'available' } };
    const adapter = { getPublicFileByPublicIds: jest.fn().mockResolvedValue(target) };
    const provider = { getDownloadTarget: jest.fn().mockResolvedValue({ kind: 'redirect', url: 'https://res.example/private/short-token' }) };
    const grants = { recordGrant: jest.fn().mockResolvedValue(true) };
    const controller = new ResourcesV1Controller(caps as any, adapter as any, undefined, undefined, grants as any, undefined, provider as any);
    const response = { redirect: jest.fn() };
    await controller.downloadFile('resource', 'version', 'file', response as any, { headers: {}, user: { id: 22 } });
    expect(provider.getDownloadTarget).toHaveBeenCalledWith(target.file, { private: true });
    expect(response.redirect).toHaveBeenCalledWith('https://res.example/private/short-token');
    expect(grants.recordGrant).toHaveBeenCalledTimes(1);
  });

  it('allows an adapter-authorized unpublished pending RES file through a signed private URL', async () => {
    const caps = { getCapabilities: jest.fn().mockResolvedValue({ resource_read: true, resources: { download: true } }) };
    const target = {
      resource: { id: 7, resource_kind: 'mod', status: 'approved', is_public: 1, visibility: 'public' },
      version: { id: 12, status: 'pending_review' },
      file: { id: 30, storage_backend: 'res', availability_status: 'pending' },
    };
    const adapter = { getPublicFileByPublicIds: jest.fn().mockResolvedValue(target) };
    const provider = { getDownloadTarget: jest.fn().mockResolvedValue({ kind: 'redirect', url: 'https://res.example/private/pending-token' }) };
    const grants = { recordGrant: jest.fn().mockResolvedValue(true) };
    const controller = new ResourcesV1Controller(caps as any, adapter as any, undefined, undefined, grants as any, undefined, provider as any);
    const response = { redirect: jest.fn() };

    await controller.downloadFile('resource', 'pending-version', 'pending-file', response as any, { headers: {}, user: { id: 22 } });

    expect(provider.getDownloadTarget).toHaveBeenCalledWith(target.file, { private: true });
    expect(response.redirect).toHaveBeenCalledWith('https://res.example/private/pending-token');
    expect(grants.recordGrant).toHaveBeenCalledTimes(1);
  });

  it('counts a completed V1 stream once and ignores an aborted response', async () => {
    const { EventEmitter } = await import('events');
    const fsPromises = await import('fs/promises');
    const path = await import('path');
    const os = await import('os');
    const folder = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'v1-complete-'));
    const filePath = path.join(folder, 'mod.jar');
    await fsPromises.writeFile(filePath, Buffer.from('jar-bytes'));
    try {
      const capabilities = { getCapabilities: jest.fn().mockResolvedValue({ resource_read: true, resources: { download: true } }) };
      const target = {
        resource: { id: 7, resource_kind: 'mod', status: 'approved', is_public: 1, visibility: 'public' },
        version: { id: 12, status: 'published' },
        file: { id: 30, storage_backend: 'managed', availability_status: 'available', storage_key: filePath, mime_type: 'application/java-archive', original_filename: 'mod.jar' },
      };
      const adapter = { getPublicFileByPublicIds: jest.fn().mockResolvedValue(target), incrementDownload: jest.fn() };
      const grants = { recordGrant: jest.fn().mockResolvedValue(true) };
      const events = { recordCompletion: jest.fn().mockResolvedValue(true) };
      const controller = new ResourcesV1Controller(capabilities as any, adapter as any, undefined, undefined, grants as any, undefined, undefined, events as any);

      const response = new EventEmitter() as any;
      response.statusCode = 200; response.writableFinished = true; response.set = jest.fn(); response.setHeader = jest.fn();
      const stream = await controller.downloadFile('resource', 'version', 'file', response as any, { headers: {}, user: { id: 22 } });
      response.emit('finish');
      await Promise.resolve();
      expect(events.recordCompletion).toHaveBeenCalledTimes(1);
      expect(events.recordCompletion).toHaveBeenCalledWith(expect.objectContaining({
        event_type: 'completed', resource_id: 7, version_id: 12, file_id: 30, client_type: 'public-v1',
      }), 'user:22');
      (stream as any).getStream?.();

      const aborted = new EventEmitter() as any;
      aborted.statusCode = 200; aborted.writableFinished = false; aborted.set = jest.fn(); aborted.setHeader = jest.fn();
      await controller.downloadFile('resource', 'version', 'file', aborted as any, { headers: {}, user: { id: 22 } });
      aborted.emit('close');
      await Promise.resolve();
      expect(events.recordCompletion).toHaveBeenCalledTimes(1);
    } finally {
      await fsPromises.rm(folder, { recursive: true, force: true });
    }
  });

  describe('HTTP Range downloads', () => {
    const fsPromises = () => import('fs/promises');
    const pathModule = () => import('path');
    const osModule = () => import('os');

    async function setupRangeDownload(contentHash?: string) {
      const fs = await fsPromises();
      const path = await pathModule();
      const folder = await fs.mkdtemp(path.join((await osModule()).tmpdir(), 'v1-range-'));
      const filePath = path.join(folder, 'mod.jar');
      await fs.writeFile(filePath, Buffer.from('0123456789'));
      const capabilities = { getCapabilities: jest.fn().mockResolvedValue({ resource_read: true, resources: { download: true } }) };
      const target = {
        resource: { id: 7, resource_kind: 'mod', status: 'approved', is_public: 1, visibility: 'public' },
        version: { id: 12, status: 'published' },
        file: {
          id: 30, storage_backend: 'managed', availability_status: 'available', storage_key: filePath,
          mime_type: 'application/java-archive', original_filename: 'mod.jar', content_hash: contentHash,
        },
      };
      const adapter = { getPublicFileByPublicIds: jest.fn().mockResolvedValue(target), incrementDownload: jest.fn() };
      const grants = { recordGrant: jest.fn().mockResolvedValue(true) };
      const controller = new ResourcesV1Controller(capabilities as any, adapter as any, undefined, undefined, grants as any);
      const { EventEmitter } = await import('events');
      const headers: Record<string, string> = {};
      const response = new EventEmitter() as any;
      response.statusCode = 200; response.writableFinished = false;
      response.status = jest.fn((code: number) => { response.statusCode = code; return response; });
      response.set = jest.fn((value: Record<string, string>) => { Object.assign(headers, value); return response; });
      response.setHeader = jest.fn();
      response.headers = headers;
      return { folder, filePath, target, adapter, grants, controller, response };
    }

    it('serves a partial V1 file download with 206, Content-Range, ETag and exact slice bytes', async () => {
      const hash = 'b'.repeat(64);
      const { folder, controller, grants, response, adapter } = await setupRangeDownload(hash);
      try {
        const stream = await controller.downloadFile('resource', 'version', 'file', response, { headers: { range: 'bytes=2-5' }, user: { id: 22 } });
        const chunks: Buffer[] = [];
        for await (const chunk of (stream as any).getStream()) chunks.push(Buffer.from(chunk));
        expect(Buffer.concat(chunks).toString()).toBe('2345');
        expect(response.status).toHaveBeenCalledWith(206);
        expect(response.headers).toMatchObject({
          'Accept-Ranges': 'bytes',
          'Content-Length': '4',
          'Content-Range': 'bytes 2-5/10',
          ETag: `"sha256-${hash}"`,
          'Content-Type': 'application/java-archive',
        });
        expect(response.headers['Last-Modified']).toBeTruthy();
        expect(grants.recordGrant).toHaveBeenCalledTimes(1);
        expect(adapter.incrementDownload).not.toHaveBeenCalled();
      } finally {
        await (await fsPromises()).rm(folder, { recursive: true, force: true });
      }
    });

    it('advertises Content-Length and Accept-Ranges on a full V1 file download', async () => {
      const { folder, controller, response } = await setupRangeDownload();
      try {
        const stream = await controller.downloadFile('resource', 'version', 'file', response, { headers: {}, user: { id: 22 } });
        const chunks: Buffer[] = [];
        for await (const chunk of (stream as any).getStream()) chunks.push(Buffer.from(chunk));
        expect(Buffer.concat(chunks).toString()).toBe('0123456789');
        expect(response.status).not.toHaveBeenCalled();
        expect(response.headers).toMatchObject({ 'Accept-Ranges': 'bytes', 'Content-Length': '10' });
        expect(response.headers['Content-Range']).toBeUndefined();
        expect(response.headers.ETag).toBeTruthy();
      } finally {
        await (await fsPromises()).rm(folder, { recursive: true, force: true });
      }
    });

    it('answers 416 for an unsatisfiable V1 range without recording a grant', async () => {
      const { folder, controller, grants, adapter, response } = await setupRangeDownload();
      try {
        const result = await controller.downloadFile('resource', 'version', 'file', response, { headers: { range: 'bytes=20-30' }, user: { id: 22 } });
        expect(result).toBeUndefined();
        expect(response.status).toHaveBeenCalledWith(416);
        expect(response.headers['Content-Range']).toBe('bytes */10');
        expect(grants.recordGrant).not.toHaveBeenCalled();
        expect(adapter.incrementDownload).not.toHaveBeenCalled();
      } finally {
        await (await fsPromises()).rm(folder, { recursive: true, force: true });
      }
    });
  });

  it('logs a warning when a V1 completion insert fails instead of swallowing it', async () => {
    const { EventEmitter } = await import('events');
    const fsPromises = await import('fs/promises');
    const path = await import('path');
    const os = await import('os');
    const folder = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'v1-warn-'));
    const filePath = path.join(folder, 'mod.jar');
    await fsPromises.writeFile(filePath, Buffer.from('jar-bytes'));
    try {
      const capabilities = { getCapabilities: jest.fn().mockResolvedValue({ resource_read: true, resources: { download: true } }) };
      const target = {
        resource: { id: 7, resource_kind: 'mod', status: 'approved', is_public: 1, visibility: 'public' },
        version: { id: 12, status: 'published' },
        file: { id: 30, storage_backend: 'managed', availability_status: 'available', storage_key: filePath, mime_type: 'application/java-archive', original_filename: 'mod.jar' },
      };
      const adapter = { getPublicFileByPublicIds: jest.fn().mockResolvedValue(target), incrementDownload: jest.fn() };
      const grants = { recordGrant: jest.fn().mockResolvedValue(true) };
      const events = { recordCompletion: jest.fn().mockRejectedValue(new Error('db unavailable')) };
      const controller = new ResourcesV1Controller(capabilities as any, adapter as any, undefined, undefined, grants as any, undefined, undefined, events as any);
      const warn = jest.spyOn((controller as any).logger, 'warn').mockImplementation(() => undefined);

      const response = new EventEmitter() as any;
      response.statusCode = 200; response.writableFinished = true; response.set = jest.fn(); response.setHeader = jest.fn();
      const stream = await controller.downloadFile('resource', 'version', 'file', response as any, { headers: {}, user: { id: 22 } });
      response.emit('finish');
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
      await new Promise<void>((resolve) => setImmediate(resolve));

      expect(events.recordCompletion).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('db unavailable'));
      (stream as any).getStream?.().destroy?.();
    } finally {
      await fsPromises.rm(folder, { recursive: true, force: true });
    }
  });

  it('warns once when DownloadEventsService is not injected while streaming managed files', async () => {
    const { EventEmitter } = await import('events');
    const fsPromises = await import('fs/promises');
    const path = await import('path');
    const os = await import('os');
    const folder = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'v1-no-events-'));
    const filePath = path.join(folder, 'mod.jar');
    await fsPromises.writeFile(filePath, Buffer.from('jar-bytes'));
    try {
      const capabilities = { getCapabilities: jest.fn().mockResolvedValue({ resource_read: true, resources: { download: true } }) };
      const target = {
        resource: { id: 7, resource_kind: 'mod', status: 'approved', is_public: 1, visibility: 'public' },
        version: { id: 12, status: 'published' },
        file: { id: 30, storage_backend: 'managed', availability_status: 'available', storage_key: filePath, mime_type: 'application/java-archive', original_filename: 'mod.jar' },
      };
      const adapter = { getPublicFileByPublicIds: jest.fn().mockResolvedValue(target), incrementDownload: jest.fn() };
      const grants = { recordGrant: jest.fn().mockResolvedValue(true) };
      const controller = new ResourcesV1Controller(capabilities as any, adapter as any, undefined, undefined, grants as any);
      const warn = jest.spyOn((controller as any).logger, 'warn').mockImplementation(() => undefined);

      for (let i = 0; i < 2; i += 1) {
        const response = new EventEmitter() as any;
        response.statusCode = 200; response.writableFinished = true; response.set = jest.fn(); response.setHeader = jest.fn();
        const stream = await controller.downloadFile('resource', 'version', 'file', response as any, { headers: {}, user: { id: 22 } });
        response.emit('close');
        (stream as any).getStream?.().destroy?.();
      }

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('DownloadEventsService'));
    } finally {
      await fsPromises.rm(folder, { recursive: true, force: true });
    }
  });

  it('does not treat a pending file on a published version as publicly downloadable', async () => {
    const caps = { getCapabilities: jest.fn().mockResolvedValue({ resource_read: true, resources: { download: true } }) };
    const target = {
      resource: { id: 7, resource_kind: 'mod', status: 'approved', is_public: 1, visibility: 'public' },
      version: { id: 12, status: 'published' },
      file: { id: 30, storage_backend: 'res', availability_status: 'pending' },
    };
    const adapter = { getPublicFileByPublicIds: jest.fn().mockResolvedValue(target) };
    const provider = { getDownloadTarget: jest.fn() };
    const controller = new ResourcesV1Controller(caps as any, adapter as any, undefined, undefined, undefined, undefined, provider as any);

    await expect(controller.downloadFile('resource', 'version', 'file', { redirect: jest.fn() } as any, { headers: {} }))
      .rejects.toThrow('文件不存在或暂不可用');
    expect(provider.getDownloadTarget).not.toHaveBeenCalled();
  });

});
