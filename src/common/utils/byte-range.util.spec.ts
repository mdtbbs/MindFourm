import { createRangeReadStream, fileEtag, parseByteRange, resolveFileRangeHeaders } from './byte-range.util';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

describe('parseByteRange', () => {
  it('returns null when no Range header was sent', () => {
    expect(parseByteRange(undefined, 100)).toBeNull();
    expect(parseByteRange(null, 100)).toBeNull();
  });

  it('parses explicit, open-ended and suffix ranges', () => {
    expect(parseByteRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 });
    expect(parseByteRange('bytes=10-', 100)).toEqual({ start: 10, end: 99 });
    expect(parseByteRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseByteRange(' BYTES=5-5 ', 100)).toEqual({ start: 5, end: 5 });
  });

  it('clamps an end past EOF and a suffix larger than the file', () => {
    expect(parseByteRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 });
    expect(parseByteRange('bytes=-500', 100)).toEqual({ start: 0, end: 99 });
  });

  it.each([
    '',
    'bytes=',
    'bytes=-',
    'items=0-1',
    'bytes=abc-1',
    'bytes=0-abc',
    'bytes=-0',
    'bytes=100-101',
    'bytes=5-4',
    'bytes=0-1,3-4',
    'bytes=-1-2',
    'bytes=1.5-2',
  ])('rejects malformed or unsatisfiable range %j', (header) => {
    expect(parseByteRange(header, 100)).toBe('invalid');
  });

  it('rejects arrays, oversized values and non-positive sizes', () => {
    expect(parseByteRange(['bytes=0-1'], 100)).toBe('invalid');
    expect(parseByteRange('bytes=0-999999999999999999999999', 100)).toBe('invalid');
    expect(parseByteRange('bytes=0-0', 0)).toBe('invalid');
    expect(parseByteRange('bytes=0-0', -1)).toBe('invalid');
    expect(parseByteRange('bytes=0-0', Number.NaN)).toBe('invalid');
  });
});

describe('resolveFileRangeHeaders', () => {
  const mtime = new Date('2026-10-13T08:00:00.000Z');

  it('describes a complete file response with range support headers', () => {
    const result = resolveFileRangeHeaders({ size: 10, mtime, contentHash: 'a'.repeat(64) });
    expect(result.status).toBe(200);
    expect(result.range).toBeNull();
    expect(result.contentLength).toBe(10);
    expect(result.headers).toMatchObject({
      'Accept-Ranges': 'bytes',
      'Content-Length': '10',
      ETag: `"sha256-${'a'.repeat(64)}"`,
      'Last-Modified': mtime.toUTCString(),
    });
    expect(result.headers['Content-Range']).toBeUndefined();
  });

  it('describes a partial response with inclusive Content-Range and slice length', () => {
    const result = resolveFileRangeHeaders({ size: 10, mtime, range: 'bytes=2-5' });
    expect(result.status).toBe(206);
    expect(result.range).toEqual({ start: 2, end: 5 });
    expect(result.contentLength).toBe(4);
    expect(result.headers).toMatchObject({
      'Accept-Ranges': 'bytes',
      'Content-Length': '4',
      'Content-Range': 'bytes 2-5/10',
      'Last-Modified': mtime.toUTCString(),
    });
  });

  it('describes an unsatisfiable response with Content-Range bytes */size', () => {
    const result = resolveFileRangeHeaders({ size: 10, mtime, range: 'bytes=20-30' });
    expect(result.status).toBe(416);
    expect(result.contentLength).toBe(0);
    expect(result.headers['Content-Range']).toBe('bytes */10');
    expect(result.headers['Content-Length']).toBeUndefined();
  });

  it('falls back to a size/mtime ETag when there is no content hash', () => {
    const result = resolveFileRangeHeaders({ size: 10, mtime });
    expect(result.headers.ETag).toMatch(/^"[a-z0-9]+-[a-z0-9]+"$/);
    expect(fileEtag({ size: 10, mtime })).toBe(result.headers.ETag);
  });
});

describe('createRangeReadStream', () => {
  it('streams the exact requested byte interval and the full file without a range', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'byte-range-'));
    const file = join(folder, 'sample.bin');
    await writeFile(file, Buffer.from('0123456789'));
    try {
      const readAll = async (stream: NodeJS.ReadableStream) => {
        const chunks: Buffer[] = [];
        for await (const chunk of stream) chunks.push(Buffer.from(chunk));
        return Buffer.concat(chunks).toString();
      };
      await expect(readAll(createRangeReadStream(file, null))).resolves.toBe('0123456789');
      await expect(readAll(createRangeReadStream(file, { start: 2, end: 5 }))).resolves.toBe('2345');
      await expect(readAll(createRangeReadStream(file, { start: 9, end: 9 }))).resolves.toBe('9');
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
});
