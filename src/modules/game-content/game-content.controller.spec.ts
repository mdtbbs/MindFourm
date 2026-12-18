import { GameContentController } from './game-content.controller';

describe('GameContentController feed', () => {
  it('redirects a granted RES map without streaming through the forum', async () => {
    const target = { resource: { id: 1 }, version: { id: 2 }, file: { id: 3, storage_backend: 'res' }, externalUrl: 'https://res.example/o/object/map.msav', path: null };
    const gameContent = { prepareMapDownload: jest.fn().mockResolvedValue(target), recordDownloadLifecycle: jest.fn().mockResolvedValue(undefined) };
    const controller = new GameContentController(gameContent as any, {} as any);
    const response = { redirect: jest.fn(), setHeader: jest.fn() };
    await controller.mapDownloadFile('map-id', { headers: {}, user: { id: 5 } } as any, response as any);
    expect(gameContent.prepareMapDownload).toHaveBeenCalled();
    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
    expect(response.redirect).toHaveBeenCalledWith('https://res.example/o/object/map.msav');
  });

  it('counts a completed stream once and never records a disconnect as completed', async () => {
    const { EventEmitter } = await import('events');
    const file = await (await import('fs/promises')).mkdtemp((await import('path')).join((await import('os')).tmpdir(), 'gc-complete-'));
    const path = (await import('path')).join(file, 'map.msav');
    await (await import('fs/promises')).writeFile(path, Buffer.from('map-bytes'));
    try {
      const target = { resource: { id: 1 }, version: { id: 2 }, file: { id: 3, storage_backend: 'managed' }, externalUrl: null, path, size: 9 };
      const gameContent = {
        prepareMapDownload: jest.fn().mockResolvedValue(target),
        recordDownloadLifecycle: jest.fn().mockResolvedValue(undefined),
        recordDownloadCompletion: jest.fn().mockResolvedValue(true),
      };
      const controller = new GameContentController(gameContent as any, {} as any);

      // Successful body: `finish` with a 2xx status records exactly one completion.
      const res = new EventEmitter() as any;
      res.statusCode = 200; res.writableFinished = true;
      res.set = jest.fn(); res.setHeader = jest.fn();
      await controller.mapDownloadFile('map-id', { headers: {}, user: { id: 5 } } as any, res as any);
      res.emit('finish'); res.emit('close');
      await Promise.resolve();
      expect(gameContent.recordDownloadCompletion).toHaveBeenCalledTimes(1);
      expect(gameContent.recordDownloadCompletion).toHaveBeenCalledWith(target, 5, expect.anything(), 'game-content', null, null);
      expect(gameContent.recordDownloadLifecycle).toHaveBeenCalledWith(target, 'started', 5, 'game-content', null, null);

      // Aborted body: `close` before the response finished must not count.
      const aborted = new EventEmitter() as any;
      aborted.statusCode = 200; aborted.writableFinished = false;
      aborted.set = jest.fn(); aborted.setHeader = jest.fn();
      await controller.mapDownloadFile('map-id', { headers: {}, user: { id: 5 } } as any, aborted as any);
      aborted.emit('close');
      await Promise.resolve();
      expect(gameContent.recordDownloadCompletion).toHaveBeenCalledTimes(1);
      expect(gameContent.recordDownloadLifecycle).toHaveBeenLastCalledWith(target, 'failed', 5, 'game-content', null, null);
    } finally {
      await (await import('fs/promises')).rm(file, { recursive: true, force: true });
    }
  });

  describe('HTTP Range downloads', () => {
    async function setupRangeDownload(contentHash?: string) {
      const { EventEmitter } = await import('events');
      const fs = await import('fs/promises');
      const path = await import('path');
      const os = await import('os');
      const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'gc-range-'));
      const filePath = path.join(folder, 'map.msav');
      await fs.writeFile(filePath, Buffer.from('0123456789'));
      const target = {
        resource: { id: 1 }, version: { id: 2 },
        file: { id: 3, storage_backend: 'managed', content_hash: contentHash, mime_type: 'application/octet-stream', original_filename: 'map.msav' },
        externalUrl: null, path: filePath, size: 10,
      };
      const gameContent = {
        prepareMapDownload: jest.fn().mockResolvedValue(target),
        recordDownloadLifecycle: jest.fn().mockResolvedValue(undefined),
        recordDownloadCompletion: jest.fn().mockResolvedValue(true),
      };
      const controller = new GameContentController(gameContent as any, {} as any);
      const headers: Record<string, string> = {};
      const response = new EventEmitter() as any;
      response.statusCode = 200; response.writableFinished = false;
      response.status = jest.fn((code: number) => { response.statusCode = code; return response; });
      response.set = jest.fn((value: Record<string, string>) => { Object.assign(headers, value); return response; });
      response.setHeader = jest.fn();
      response.headers = headers;
      return { folder, filePath, target, gameContent, controller, response };
    }

    it('serves a partial map download with 206, Content-Range, ETag and exact slice bytes', async () => {
      const hash = 'c'.repeat(64);
      const { folder, controller, gameContent, response, target } = await setupRangeDownload(hash);
      try {
        const stream = await controller.mapDownloadFile('map-id', { headers: { range: 'bytes=2-5' }, user: { id: 5 } } as any, response);
        const chunks: Buffer[] = [];
        for await (const chunk of (stream as any).getStream()) chunks.push(Buffer.from(chunk));
        expect(Buffer.concat(chunks).toString()).toBe('2345');
        expect(response.status).toHaveBeenCalledWith(206);
        expect(response.headers).toMatchObject({
          'Accept-Ranges': 'bytes',
          'Content-Length': '4',
          'Content-Range': 'bytes 2-5/10',
          ETag: `"sha256-${hash}"`,
          'Cache-Control': 'private, no-store',
          'Content-Type': 'application/octet-stream',
        });
        expect(response.headers['Last-Modified']).toBeTruthy();
        expect(gameContent.recordDownloadLifecycle).toHaveBeenCalledWith(target, 'started', 5, 'game-content', null, null);
      } finally {
        await (await import('fs/promises')).rm(folder, { recursive: true, force: true });
      }
    });

    it('advertises Content-Length, Accept-Ranges and ETag on a full map download', async () => {
      const { folder, controller, response } = await setupRangeDownload();
      try {
        const stream = await controller.mapDownloadFile('map-id', { headers: {}, user: { id: 5 } } as any, response);
        const chunks: Buffer[] = [];
        for await (const chunk of (stream as any).getStream()) chunks.push(Buffer.from(chunk));
        expect(Buffer.concat(chunks).toString()).toBe('0123456789');
        expect(response.status).not.toHaveBeenCalled();
        expect(response.headers).toMatchObject({ 'Accept-Ranges': 'bytes', 'Content-Length': '10' });
        expect(response.headers['Content-Range']).toBeUndefined();
        expect(response.headers.ETag).toBeTruthy();
      } finally {
        await (await import('fs/promises')).rm(folder, { recursive: true, force: true });
      }
    });

    it('answers 416 for an unsatisfiable map range without recording a started transfer', async () => {
      const { folder, controller, gameContent, response } = await setupRangeDownload();
      try {
        const result = await controller.mapDownloadFile('map-id', { headers: { range: 'bytes=20-30' }, user: { id: 5 } } as any, response);
        expect(result).toBeUndefined();
        expect(response.status).toHaveBeenCalledWith(416);
        expect(response.headers['Content-Range']).toBe('bytes */10');
        expect(gameContent.recordDownloadLifecycle).not.toHaveBeenCalled();
        expect(gameContent.recordDownloadCompletion).not.toHaveBeenCalled();
      } finally {
        await (await import('fs/promises')).rm(folder, { recursive: true, force: true });
      }
    });
  });

  it('redirects RES previews while leaving legacy buffer responses available', async () => {
    const gameContent = { preview: jest.fn().mockResolvedValue({ redirectUrl: 'https://res.example/o/preview/preview.png' }) };
    const controller = new GameContentController(gameContent as any, {} as any);
    const response = { redirect: jest.fn(), setHeader: jest.fn(), send: jest.fn() };
    await controller.mapPreview('map-id', response as any);
    expect(response.redirect).toHaveBeenCalledWith('https://res.example/o/preview/preview.png');
    expect(response.send).not.toHaveBeenCalled();
  });

  it('returns real featured resources from the shared public list filter', async () => {
    const gameContent = {
      list: jest.fn(async (type, query) => ({ data: query.featuredOnly ? [{ id: `${type}-featured`, createdAt: new Date('2026-09-24T00:00:00Z') }] : [], pagination: {} })),
    };
    const controller = new GameContentController(gameContent as any, {} as any);
    const response = await controller.feed('featured', '12');
    expect(gameContent.list).toHaveBeenCalledWith('blueprint', { sort: 'latest', limit: '12', featuredOnly: true });
    expect(gameContent.list).toHaveBeenCalledWith('map', { sort: 'latest', limit: '12', featuredOnly: true });
    expect(response.sections).toHaveLength(1);
    expect(response.sections[0]).toMatchObject({ type: 'featured', title: '精选内容' });
    expect(response.sections[0].items).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'blueprint-featured' }), expect.objectContaining({ id: 'map-featured' })]));
  });

  it('uses the persisted seven-day trending query instead of total download counts', async () => {
    const gameContent = { list: jest.fn().mockResolvedValue({ data: [], pagination: {} }) };
    const controller = new GameContentController(gameContent as any, {} as any);
    await controller.feed('trending', '8');
    expect(gameContent.list).toHaveBeenCalledWith('blueprint', { sort: 'trending', limit: '8' });
    expect(gameContent.list).toHaveBeenCalledWith('map', { sort: 'trending', limit: '8' });
  });
});
