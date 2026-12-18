import { BadRequestException } from '@nestjs/common';
import type { Response } from 'express';
import { ResourcesController } from './resources.controller';
import { ResourcesService } from './resources.service';
import { DownloadEventsService } from '../downloads/download-events.service';
import { RESOURCE_TRANSFER_FORMAT } from './resource-transfer.util';
import { mkdtemp, writeFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

describe('ResourcesController.getById', () => {
  const response = {
    redirect: jest.fn(),
    json: jest.fn(),
  } as unknown as Response;
  const resourcesService = {
    findMergedResourceTarget: jest.fn(),
    getByIdWithVersions: jest.fn(),
  };

  let controller: ResourcesController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = Object.create(ResourcesController.prototype) as ResourcesController;
    Object.defineProperty(controller, 'resourcesService', { value: resourcesService });
    response.redirect = jest.fn() as unknown as Response['redirect'];
    response.json = jest.fn() as unknown as Response['json'];
  });

  it('returns a JSON envelope for an ordinary resource', async () => {
    const resource = { id: 12, title: 'Resource 12' };
    resourcesService.findMergedResourceTarget.mockResolvedValue(null);
    resourcesService.getByIdWithVersions.mockResolvedValue(resource);

    await controller.getById(12, { user: { id: 7 } }, response);

    expect(response.redirect).not.toHaveBeenCalled();
    expect(resourcesService.getByIdWithVersions).toHaveBeenCalledWith(12, { id: 7 });
    expect(response.json).toHaveBeenCalledWith({ success: true, data: resource });
  });

  it('permanently redirects a merged resource to its canonical id', async () => {
    resourcesService.findMergedResourceTarget.mockResolvedValue(3);

    await controller.getById(12, { user: null }, response);

    expect(response.redirect).toHaveBeenCalledWith(301, '/api/resources/3');
    expect(resourcesService.getByIdWithVersions).not.toHaveBeenCalled();
    expect(response.json).not.toHaveBeenCalled();
  });
});

describe('ResourcesController resource transfer', () => {
  it('exports a source-bound transfer manifest for an administrator', async () => {
    const controller = Object.create(ResourcesController.prototype) as ResourcesController;
    const resource = { id: 12, public_id: 'public-12', title: 'Map' };
    const resourcesService = { getTransferExportData: jest.fn().mockResolvedValue(resource) };
    Object.defineProperty(controller, 'resourcesService', { value: resourcesService });
    Object.defineProperty(controller, 'siteConfig', { value: { current: { profile: 'mindustry-club', domain: 'mindustry.club' } } });

    const manifest = await controller.exportManifest(12, { user: { id: 7, role: 'admin' } });

    expect(resourcesService.getTransferExportData).toHaveBeenCalledWith(12, { id: 7, role: 'admin' });
    expect(manifest).toMatchObject({
      format: RESOURCE_TRANSFER_FORMAT,
      origin: { site: 'mindustry-club', resource_id: '12' },
      resource: { title: 'Map' },
    });
  });

  it('imports an external resource with trusted origin provenance', async () => {
    const controller = Object.create(ResourcesController.prototype) as ResourcesController;
    const resourcesService = { create: jest.fn().mockResolvedValue({ id: 92, title: 'Mod' }) };
    Object.defineProperty(controller, 'resourcesService', { value: resourcesService });
    Object.defineProperty(controller, 'siteConfig', { value: { current: { profile: 'mindustry-club' } } });
    Object.defineProperty(controller, 'resourceStorageService', { value: { storeIncoming: jest.fn() } });
    Object.defineProperty(controller, 'logsService', { value: { log: jest.fn().mockResolvedValue(undefined) } });
    const manifest = {
      format: RESOURCE_TRANSFER_FORMAT,
      origin: { site: 'mdtbbs', resource_id: '23', url: 'https://mdtbbs.cn/resources/23' },
      resource: {
        title: 'Mod', resource_type: 'external', resource_kind: 'mod', version: '1.0.0',
        external_url: 'https://github.com/example/mod', is_public: 1,
      },
    };

    const result = await controller.importManifest({ manifest: JSON.stringify(manifest), is_public: '1' }, undefined, {
      user: { id: 7, role: 'admin' }, headers: {},
    });

    expect(resourcesService.create).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Mod', resource_type: 'external' }),
      7,
      undefined,
      expect.objectContaining({ origin: { site: 'mdtbbs', resourceId: '23', url: 'https://mdtbbs.cn/resources/23' } }),
    );
    expect(result).toEqual({ resource: { id: 92, title: 'Mod' } });
  });
});

describe('ResourcesController internal file access', () => {
  function setup(resource: any) {
    const controller = Object.create(ResourcesController.prototype) as ResourcesController;
    const domain = { getForFileAccess: jest.fn().mockResolvedValue(resource), incrementDownload: jest.fn().mockResolvedValue(undefined) };
    const previews = { getResPreviewUrl: jest.fn().mockResolvedValue(null), readPreview: jest.fn().mockResolvedValue(Buffer.from('png')), supports: jest.fn().mockReturnValue(true), enqueue: jest.fn().mockResolvedValue(undefined) };
    const downloadPolicy = { assertDownloadAuthentication: jest.fn().mockResolvedValue(undefined) };
    const logger = { warn: jest.fn(), error: jest.fn(), log: jest.fn() };
    Object.defineProperty(controller, 'resourcesService', { value: domain });
    Object.defineProperty(controller, 'resourcePreviewService', { value: previews });
    Object.defineProperty(controller, 'downloadPolicy', { value: downloadPolicy });
    Object.defineProperty(controller, 'logOperation', { value: jest.fn() });
    Object.defineProperty(controller, 'logger', { value: logger });
    return { controller, domain, previews, downloadPolicy, logger };
  }

  it('passes the authorized storage key to the preview reader and returns only image bytes', async () => {
    const resource = { id: 12, renderer_status: 'ready', renderer_preview_key: 'map/preview.png' };
    const { controller, domain, previews } = setup(resource);
    const response = { setHeader: jest.fn(), send: jest.fn() };
    await controller.getPreview(12, { user: null }, response as any);
    expect(domain.getForFileAccess).toHaveBeenCalledWith(12, null);
    expect(previews.readPreview).toHaveBeenCalledWith(resource);
    expect(response.send).toHaveBeenCalledWith(Buffer.from('png'));
  });

  it('redirects a RES file after recording DownloadGrant on the legacy web download route', async () => {
    const { controller, domain } = setup({ id: 12, status: 'approved', is_public: 1, file_path: null });
    const stored = { version: { id: 31 }, file: { id: 42, storage_backend: 'res' } };
    Object.assign(domain, { findStoredDownloadFile: jest.fn().mockResolvedValue(stored) });
    const provider = { getDownloadTarget: jest.fn().mockResolvedValue({ kind: 'redirect', url: 'https://res.example/o/object/map.msav' }) };
    const grants = { recordGrant: jest.fn().mockResolvedValue(true) };
    Object.defineProperty(controller, 'fileProvider', { value: provider });
    Object.defineProperty(controller, 'downloadGrants', { value: grants });
    const response = { redirect: jest.fn() };
    await controller.download(12, undefined, response as any, { user: { id: 9 } });
    expect(grants.recordGrant).toHaveBeenCalledWith(expect.objectContaining({ resourceId: 12, versionId: 31, fileId: 42, backend: 'res' }), 'user:9');
    expect(response.redirect).toHaveBeenCalledWith(302, 'https://res.example/o/object/map.msav');
    expect(domain.incrementDownload).not.toHaveBeenCalled();
  });

  it('streams a root resource file without requiring a version id', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'forum-download-test-'));
    try {
      const file = join(folder, 'map.msav');
      await writeFile(file, Buffer.from('actual map bytes'));
      const { controller, domain } = setup({ id: 12, file_path: file, file_name: 'map.msav', mime_type: 'application/octet-stream' });
      const response = { set: jest.fn() };
      const download = await controller.download(12, undefined, response as any, { user: null });
      const chunks: Buffer[] = [];
      for await (const chunk of (download as any).getStream()) chunks.push(Buffer.from(chunk));
      expect(Buffer.concat(chunks).toString()).toBe('actual map bytes');
      expect(domain.incrementDownload).toHaveBeenCalledWith(12);
    } finally { await rm(folder, { recursive: true, force: true }); }
  });

  it('records a completed managed stream once and skips grants for an aborted body', async () => {
    const { EventEmitter } = await import('events');
    const folder = await mkdtemp(join(tmpdir(), 'forum-download-complete-'));
    try {
      const file = join(folder, 'map.msav');
      await writeFile(file, Buffer.from('actual map bytes'));
      const { controller, domain } = setup({ id: 12, file_path: file, file_name: 'map.msav', mime_type: 'application/octet-stream' });
      const events = { recordCompletion: jest.fn().mockResolvedValue(true) };
      Object.defineProperty(controller, 'downloadEvents', { value: events });

      const response = new EventEmitter() as any;
      response.statusCode = 200; response.writableFinished = true; response.set = jest.fn();
      const download = await controller.download(12, undefined, response as any, { user: { id: 9 }, headers: {} });
      response.emit('finish');
      await Promise.resolve();
      expect(events.recordCompletion).toHaveBeenCalledTimes(1);
      expect(events.recordCompletion).toHaveBeenCalledWith(expect.objectContaining({
        event_type: 'completed', resource_id: 12, user_id: 9, client_type: 'web',
      }), 'user:9');
      (download as any).getStream?.();

      const aborted = new EventEmitter() as any;
      aborted.statusCode = 200; aborted.writableFinished = false; aborted.set = jest.fn();
      await controller.download(12, undefined, aborted as any, { user: { id: 9 }, headers: {} });
      aborted.emit('close');
      await Promise.resolve();
      expect(events.recordCompletion).toHaveBeenCalledTimes(1);
      expect(domain.incrementDownload).toHaveBeenCalledTimes(2);
    } finally { await rm(folder, { recursive: true, force: true }); }
  });

  it('warns once when DownloadEventsService is not injected while streaming managed files', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'forum-download-no-events-'));
    try {
      const file = join(folder, 'map.msav');
      await writeFile(file, Buffer.from('actual map bytes'));
      const { controller, logger } = setup({ id: 12, file_path: file, file_name: 'map.msav', mime_type: 'application/octet-stream' });

      for (let i = 0; i < 2; i += 1) {
        const response = { set: jest.fn() };
        const download = await controller.download(12, undefined, response as any, { user: null, headers: {} });
        (download as any).getStream?.().destroy?.();
      }

      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('DownloadEventsService'));
    } finally { await rm(folder, { recursive: true, force: true }); }
  });

  it('attributes a legacy root-file completion to no version or file row', async () => {
    const { EventEmitter } = await import('events');
    const folder = await mkdtemp(join(tmpdir(), 'forum-download-legacy-'));
    try {
      const file = join(folder, 'legacy-root.msav');
      await writeFile(file, Buffer.from('legacy root bytes'));
      // The root file is streamed while a published version with its own file
      // row exists under a different path. Recording `stored` would hang the
      // completion on the file that was never sent.
      const { controller, domain } = setup({ id: 12, file_path: file, file_name: 'legacy-root.msav', mime_type: 'application/octet-stream' });
      Object.assign(domain, {
        findStoredDownloadFile: jest.fn().mockResolvedValue({ version: { id: 31, file_path: join(folder, 'published-but-not-streamed.msav') }, file: { id: 42 } }),
      });
      const events = { recordCompletion: jest.fn().mockResolvedValue(true) };
      Object.defineProperty(controller, 'downloadEvents', { value: events });

      const response = new EventEmitter() as any;
      response.statusCode = 200; response.writableFinished = true; response.set = jest.fn();
      const download = await controller.download(12, undefined, response as any, { user: null, headers: {} });
      response.emit('finish');
      await Promise.resolve();

      expect(events.recordCompletion).toHaveBeenCalledWith(expect.objectContaining({
        resource_id: 12, version_id: null, file_id: null,
      }), expect.any(String));
      (download as any).getStream?.();
    } finally { await rm(folder, { recursive: true, force: true }); }
  });

  it('attributes a versioned completion to the version and file that were streamed', async () => {
    const { EventEmitter } = await import('events');
    const folder = await mkdtemp(join(tmpdir(), 'forum-download-versioned-'));
    try {
      const file = join(folder, 'v3.msav');
      await writeFile(file, Buffer.from('v3 bytes'));
      const { controller, domain } = setup({ id: 12, file_path: null });
      Object.assign(domain, {
        findStoredDownloadFile: jest.fn().mockResolvedValue({ version: { id: 31, file_path: file }, file: { id: 42 } }),
      });
      Object.defineProperty(controller, 'versionService', {
        value: { getDownloadTarget: jest.fn().mockResolvedValue({ id: 31, file_path: file, mime_type: 'application/octet-stream', file_name: 'v3.msav' }) },
      });
      const events = { recordCompletion: jest.fn().mockResolvedValue(true) };
      Object.defineProperty(controller, 'downloadEvents', { value: events });

      const response = new EventEmitter() as any;
      response.statusCode = 200; response.writableFinished = true; response.set = jest.fn();
      const download = await controller.download(12, '31', response as any, { user: { id: 9 }, headers: {} });
      response.emit('finish');
      await Promise.resolve();

      expect(events.recordCompletion).toHaveBeenCalledWith(expect.objectContaining({
        resource_id: 12, version_id: 31, file_id: 42,
      }), 'user:9');
      (download as any).getStream?.();
    } finally { await rm(folder, { recursive: true, force: true }); }
  });

  it('attributes a bare-request completion to the published version whose bytes were streamed', async () => {
    const { EventEmitter } = await import('events');
    const folder = await mkdtemp(join(tmpdir(), 'forum-download-bare-published-'));
    try {
      const file = join(folder, 'published-v3.msav');
      await writeFile(file, Buffer.from('published v3 bytes'));
      // `getForFileAccess` has already swapped the resource's own path for the
      // latest published version's, so a request that named no version still
      // streams the version's bytes and must be recorded against it.
      const { controller, domain } = setup({ id: 12, file_path: file, file_name: 'published-v3.msav', mime_type: 'application/octet-stream' });
      Object.assign(domain, {
        findStoredDownloadFile: jest.fn().mockResolvedValue({ version: { id: 31, file_path: file }, file: { id: 42 } }),
      });
      const events = { recordCompletion: jest.fn().mockResolvedValue(true) };
      Object.defineProperty(controller, 'downloadEvents', { value: events });

      const response = new EventEmitter() as any;
      response.statusCode = 200; response.writableFinished = true; response.set = jest.fn();
      const download = await controller.download(12, undefined, response as any, { user: null, headers: {} });
      response.emit('finish');
      await Promise.resolve();

      // Nulling both ids here would give this request a different dedup key from
      // `/download?version_id=31` for the same bytes, counting one visitor twice.
      expect(events.recordCompletion).toHaveBeenCalledWith(expect.objectContaining({
        resource_id: 12, version_id: 31, file_id: 42,
      }), expect.any(String));
      (download as any).getStream?.();
    } finally { await rm(folder, { recursive: true, force: true }); }
  });

  it('attributes an explicit download of an older version to that version row', async () => {
    const { EventEmitter } = await import('events');
    const folder = await mkdtemp(join(tmpdir(), 'forum-download-old-version-'));
    try {
      const oldFile = join(folder, 'v2.msav');
      await writeFile(oldFile, Buffer.from('v2 bytes'));
      // `/download?version_id=31` naming an older version whose path differs
      // from the resource's current path: the older version is what streamed.
      const { controller, domain } = setup({ id: 12, file_path: join(folder, 'v4.msav'), file_name: 'v4.msav', mime_type: 'application/octet-stream' });
      Object.assign(domain, {
        findStoredDownloadFile: jest.fn().mockResolvedValue({ version: { id: 31, file_path: oldFile }, file: { id: 42 } }),
      });
      Object.defineProperty(controller, 'versionService', {
        value: { getDownloadTarget: jest.fn().mockResolvedValue({ id: 31, file_path: oldFile, mime_type: 'application/octet-stream', file_name: 'v2.msav' }) },
      });
      const events = { recordCompletion: jest.fn().mockResolvedValue(true) };
      Object.defineProperty(controller, 'downloadEvents', { value: events });

      const response = new EventEmitter() as any;
      response.statusCode = 200; response.writableFinished = true; response.set = jest.fn();
      const download = await controller.download(12, '31', response as any, { user: null, headers: {} });
      response.emit('finish');
      await Promise.resolve();

      expect(events.recordCompletion).toHaveBeenCalledWith(expect.objectContaining({
        resource_id: 12, version_id: 31, file_id: 42,
      }), expect.any(String));
      (download as any).getStream?.();
    } finally { await rm(folder, { recursive: true, force: true }); }
  });

  it('preserves the validated MFL download redirect internally', async () => {
    const { controller } = setup({ id: 12, use_mfl: 1, mfl_download_url: 'https://files.example.test/map.msav' });
    const response = { redirect: jest.fn() };
    await controller.download(12, undefined, response as any, { user: null });
    expect(response.redirect).toHaveBeenCalledWith('https://files.example.test/map.msav');
  });

  it('passes file source fields to an authorized preview retry', async () => {
    const resource = { id: 12, resource_kind: 'map', file_path: '/private/map.msav', content_hash: 'sha256' };
    const { controller, domain, previews } = setup(resource);
    const user = { id: 7, role: 'admin' };
    await controller.retryPreview(12, { user });
    expect(domain.getForFileAccess).toHaveBeenCalledWith(12, user);
    expect(previews.enqueue).toHaveBeenCalledWith(resource);
  });

  it('counts one completion when a bare request and ?version_id meet a forked pointer state', async () => {
    // Forked state: `latest_published_version_id` names v31 — the row whose path
    // `getForFileAccess` rewrote the streamed path from — while a merged-in v9
    // carries a newer `published_at`. Resolving the bare request to the
    // newest-published row would name v9, a file whose bytes never left the
    // server: the path check would drop the pair, the completion would fall back
    // to the resource-wide dedup key, and the same visitor hitting both entry
    // points within a minute would be counted twice. Reverting the bare-request
    // resolution to a plain newest-published query must fail this test.
    const { EventEmitter } = await import('events');
    const folder = await mkdtemp(join(tmpdir(), 'forum-download-forked-'));
    // Pin the clock: both completions must land in one dedup bucket for the
    // "counted once" half of this test to be about the key, not the minute.
    jest.useFakeTimers({ now: new Date('2026-10-13T08:00:00.000Z') });
    try {
      const file = join(folder, 'pointer-v31.msav');
      await writeFile(file, Buffer.from('pointer v31 bytes'));

      const controller = Object.create(ResourcesController.prototype) as ResourcesController;
      const service = Object.assign(Object.create(ResourcesService.prototype), {
        // Simulates `getForFileAccess` handing back the resource with the
        // pointer's path already swapped in for the stream.
        getForFileAccess: jest.fn().mockResolvedValue({ id: 12, file_path: file, file_name: 'pointer-v31.msav', mime_type: 'application/octet-stream', latest_published_version_id: 31 }),
        incrementDownload: jest.fn().mockResolvedValue(undefined),
        resourceRepository: { findOne: jest.fn().mockResolvedValue({ id: 12, latest_published_version_id: 31 }) },
        versionRepository: {
          findOne: jest.fn().mockResolvedValue({ id: 31, resource_id: 12, status: 'published', file_path: file }),
          // The fallback resolution: present, but the pointer wins, so it must
          // never be consulted for this bare request.
          find: jest.fn().mockResolvedValue([{ id: 9, resource_id: 12, status: 'published', file_path: join(folder, 'merged-v9.msav') }]),
        },
        resourceFileRepository: { findOne: jest.fn().mockResolvedValue({ id: 42 }) },
      }) as ResourcesService & Record<string, any>;
      Object.defineProperty(controller, 'resourcesService', { value: service });
      Object.defineProperty(controller, 'downloadPolicy', { value: { assertDownloadAuthentication: jest.fn().mockResolvedValue(undefined) } });
      Object.defineProperty(controller, 'versionService', {
        value: { getDownloadTarget: jest.fn().mockResolvedValue({ id: 31, file_path: file, mime_type: 'application/octet-stream', file_name: 'pointer-v31.msav' }) },
      });

      // Real completion service, backed by a repository that enforces the
      // `(dedup_key, dedup_bucket)` unique index the way MySQL does.
      const seen = new Set<string>();
      const inserted: any[] = [];
      const insert = jest.fn(async (value: any) => {
        const key = `${value.dedup_key}:${value.dedup_bucket}`;
        if (seen.has(key)) { const error: any = new Error('duplicate key'); error.code = 'ER_DUP_ENTRY'; throw error; }
        seen.add(key);
        inserted.push(value);
      });
      Object.defineProperty(controller, 'downloadEvents', { value: new DownloadEventsService({ insert } as any) });

      const req = { user: null, headers: { 'user-agent': 'jest-forked-download-probe' }, ip: '203.0.113.9' };
      const finish = async (response: any) => { response.emit('finish'); for (let i = 0; i < 8; i += 1) await Promise.resolve(); };

      const bare = new EventEmitter() as any;
      bare.statusCode = 200; bare.writableFinished = true; bare.set = jest.fn();
      await controller.download(12, undefined, bare, req);
      await finish(bare);

      // The bare request streamed the pointer row's bytes, so it must be
      // recorded against v31/42 — not v9, and not a pair of nulls.
      expect(service.versionRepository.find).not.toHaveBeenCalled();
      expect(inserted).toHaveLength(1);
      expect(inserted[0]).toMatchObject({ event_type: 'completed', resource_id: 12, version_id: 31, file_id: 42 });

      const versioned = new EventEmitter() as any;
      versioned.statusCode = 200; versioned.writableFinished = true; versioned.set = jest.fn();
      await controller.download(12, '31', versioned, req);
      await finish(versioned);

      // Both requests derive the same dedup key, so the second is a replay of
      // the first within the minute and the visitor is counted once.
      expect(insert).toHaveBeenCalledTimes(2);
      expect(new Set(insert.mock.calls.map(([value]: any[]) => value.dedup_key)).size).toBe(1);
      expect(inserted).toHaveLength(1);
    } finally {
      jest.useRealTimers();
      await rm(folder, { recursive: true, force: true });
    }
  });

  describe('HTTP Range downloads', () => {
    async function rangeResponse() {
      const { EventEmitter } = await import('events');
      const headers: Record<string, string> = {};
      const response = new EventEmitter() as any;
      response.statusCode = 200;
      response.writableFinished = false;
      response.status = jest.fn((code: number) => { response.statusCode = code; return response; });
      response.set = jest.fn((value: Record<string, string>) => { Object.assign(headers, value); return response; });
      response.setHeader = jest.fn();
      response.headers = headers;
      return response;
    }

    it('serves a partial web download with 206, Content-Range and exact slice bytes', async () => {
      const folder = await mkdtemp(join(tmpdir(), 'forum-download-range-'));
      try {
        const file = join(folder, 'map.msav');
        await writeFile(file, Buffer.from('0123456789'));
        const hash = 'a'.repeat(64);
        const { controller, domain } = setup({ id: 12, file_path: file, file_name: 'map.msav', mime_type: 'application/octet-stream', content_hash: hash });
        const response = await rangeResponse();
        const download = await controller.download(12, undefined, response, { user: null, headers: { range: 'bytes=2-5' } });
        const chunks: Buffer[] = [];
        for await (const chunk of (download as any).getStream()) chunks.push(Buffer.from(chunk));
        expect(Buffer.concat(chunks).toString()).toBe('2345');
        expect(response.status).toHaveBeenCalledWith(206);
        expect(response.headers).toMatchObject({
          'Accept-Ranges': 'bytes',
          'Content-Length': '4',
          'Content-Range': 'bytes 2-5/10',
          ETag: `"sha256-${hash}"`,
          'Content-Type': 'application/octet-stream',
        });
        expect(response.headers['Last-Modified']).toBeTruthy();
        expect(domain.incrementDownload).toHaveBeenCalledTimes(1);
      } finally { await rm(folder, { recursive: true, force: true }); }
    });

    it('advertises Accept-Ranges, Content-Length and ETag on a full web download', async () => {
      const folder = await mkdtemp(join(tmpdir(), 'forum-download-full-'));
      try {
        const file = join(folder, 'map.msav');
        await writeFile(file, Buffer.from('0123456789'));
        const { controller } = setup({ id: 12, file_path: file, file_name: 'map.msav', mime_type: 'application/octet-stream' });
        const response = await rangeResponse();
        const download = await controller.download(12, undefined, response, { user: null, headers: {} });
        const chunks: Buffer[] = [];
        for await (const chunk of (download as any).getStream()) chunks.push(Buffer.from(chunk));
        expect(Buffer.concat(chunks).toString()).toBe('0123456789');
        expect(response.status).not.toHaveBeenCalled();
        expect(response.headers).toMatchObject({ 'Accept-Ranges': 'bytes', 'Content-Length': '10' });
        expect(response.headers['Content-Range']).toBeUndefined();
        expect(response.headers.ETag).toBeTruthy();
        expect(response.headers['Last-Modified']).toBeTruthy();
      } finally { await rm(folder, { recursive: true, force: true }); }
    });

    it('answers 416 for an unsatisfiable web range without crediting or reading the file', async () => {
      const folder = await mkdtemp(join(tmpdir(), 'forum-download-416-'));
      try {
        const file = join(folder, 'map.msav');
        await writeFile(file, Buffer.from('0123456789'));
        const { controller, domain } = setup({ id: 12, file_path: file, file_name: 'map.msav', mime_type: 'application/octet-stream' });
        const response = await rangeResponse();
        const result = await controller.download(12, undefined, response, { user: null, headers: { range: 'bytes=50-60' } });
        expect(result).toBeUndefined();
        expect(response.status).toHaveBeenCalledWith(416);
        expect(response.headers['Content-Range']).toBe('bytes */10');
        expect(domain.incrementDownload).not.toHaveBeenCalled();
      } finally { await rm(folder, { recursive: true, force: true }); }
    });
  });
});

/**
 * Issue #70, scope boundary: `GET /api/resources` answers the Mod dependency
 * conditions, while `GET /api/resources/admin` cannot. The two routes differ
 * only in the scope they pass to the same service, so the contract — a 400 for
 * the two Mod keys on the admin route, filtering on the public one — has to be
 * pinned at the controller boundary.
 *
 * The service is real (built over mocked repositories) so removing the scope
 * guard cannot pass by keeping a stub in place: the un-guarded admin call
 * resolves with a widened list instead of rejecting.
 */
describe('ResourcesController Mod dependency scopes', () => {
  const buildMinimalService = () => {
    const queryBuilder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      maxExecutionTime: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getRawAndEntities: jest.fn().mockResolvedValue({ entities: [], raw: [] }),
    };
    const resourceRepository = {
      find: jest.fn().mockResolvedValue([]),
      createQueryBuilder: jest.fn(() => queryBuilder),
    };
    const service = Object.assign(Object.create(ResourcesService.prototype), {
      resourceRepository,
      dataSource: { query: jest.fn().mockResolvedValue([]) },
    });
    const controller = Object.create(ResourcesController.prototype) as ResourcesController;
    Object.defineProperty(controller, 'resourcesService', { value: service });
    return { controller, resourceRepository };
  };

  it('refuses both Mod conditions on the admin route instead of returning an unfiltered page', async () => {
    const { controller, resourceRepository } = buildMinimalService();

    await expect(controller.getAdminList({ required_mods: 'alpha.mod' } as any))
      .rejects.toThrow(BadRequestException);
    await expect(controller.getAdminList({ excluded_mods: 'rival.mod' } as any))
      .rejects.toThrow(BadRequestException);
    // Refused, not answered: no widened list was ever queried.
    expect(resourceRepository.find).not.toHaveBeenCalled();
  });

  it('leaves the admin route unchanged for every other condition', async () => {
    const { controller, resourceRepository } = buildMinimalService();

    await expect(controller.getAdminList({ status: 'pending', required_mods: ' , ' } as any))
      .resolves.toBeDefined();
    expect(resourceRepository.find).toHaveBeenCalled();
  });

  it('keeps answering the Mod conditions on the public route', async () => {
    const { controller } = buildMinimalService();

    // Same request as the refused admin one: the refusal is scoped to the
    // admin/moderation scope, not to the parameters themselves.
    await expect(controller.getList({ resource_kind: 'map', required_mods: 'alpha.mod' } as any))
      .resolves.toBeDefined();
  });
});
