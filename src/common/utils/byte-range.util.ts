import { createReadStream, type ReadStream } from 'node:fs';

/**
 * Single-range HTTP byte-range support for forum-served files.
 *
 * The three local download routes (web, public V1, game-content) previously
 * always streamed the whole file, so resumable downloads and weak-network
 * retries re-fetched large resources from byte 0. These helpers own the
 * parsing and header contract once so all three routes answer Range requests
 * identically (including 416 for malformed or unsatisfiable ranges).
 */
export type ByteRange = { start: number; end: number };
export type ParsedByteRange = ByteRange | 'invalid' | null;

export type LocalFileRangeResponse =
  | { status: 416; range: null; contentLength: 0; headers: Record<string, string> }
  | { status: 200; range: null; contentLength: number; headers: Record<string, string> }
  | { status: 206; range: ByteRange; contentLength: number; headers: Record<string, string> };

/**
 * Parse a single `Range` header against a known file size.
 *
 * - missing header -> `null` (serve the complete file)
 * - valid single range -> inclusive `{ start, end }`
 * - malformed, multi-range, or unsatisfiable range -> `'invalid'` (answer 416)
 *
 * `size <= 0` makes every range unsatisfiable. Suffix ranges (`bytes=-N`)
 * select the last N bytes (or the whole file when N exceeds its size), and an
 * end past EOF is clamped to the last byte per RFC 9110.
 */
export function parseByteRange(header: unknown, size: number): ParsedByteRange {
  if (header === undefined || header === null) return null;
  if (Array.isArray(header)) return 'invalid';
  if (typeof header !== 'string') return 'invalid';
  if (!Number.isSafeInteger(size) || size < 0) return 'invalid';
  const value = header.trim();
  if (!value) return 'invalid';
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
  if (!match) return 'invalid';
  if (size === 0) return 'invalid';

  const startText = match[1] ?? '';
  const endText = match[2] ?? '';
  if (startText === '' && endText === '') return 'invalid';

  if (startText === '') {
    if (!/^\d+$/.test(endText)) return 'invalid';
    const suffix = Number(endText);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return 'invalid';
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }

  if (!/^\d+$/.test(startText)) return 'invalid';
  const start = Number(startText);
  if (!Number.isSafeInteger(start) || start >= size) return 'invalid';
  if (endText === '') return { start, end: size - 1 };
  if (!/^\d+$/.test(endText)) return 'invalid';
  const requestedEnd = Number(endText);
  if (!Number.isSafeInteger(requestedEnd) || requestedEnd < start) return 'invalid';
  return { start, end: Math.min(requestedEnd, size - 1) };
}

/**
 * Strong ETag source for a local file: prefer the stored SHA-256 content hash,
 * fall back to a size + mtime-second fingerprint when no hash exists.
 */
export function fileEtag(input: { contentHash?: string | null; size: number; mtime: Date }): string {
  const raw = typeof input.contentHash === 'string' ? input.contentHash.trim() : '';
  const safe = raw.replace(/["\\\r\n]/g, '');
  if (safe) {
    return /^[a-f0-9]{64}$/i.test(safe) ? `"sha256-${safe.toLowerCase()}"` : `"${safe}"`;
  }
  const mtimeMs = input.mtime instanceof Date && Number.isFinite(input.mtime.getTime())
    ? input.mtime.getTime()
    : 0;
  return `"${input.size.toString(16)}-${Math.floor(mtimeMs / 1000).toString(16)}"`;
}

/**
 * Resolve the range status and response headers for one local file.
 *
 * 200: complete file; 206: inclusive range with Content-Range/Content-Length;
 * 416: unsatisfiable range with `Content-Range: bytes * /<size>` (no body).
 */
export function resolveFileRangeHeaders(input: {
  size: number;
  mtime: Date;
  contentHash?: string | null;
  range?: unknown;
}): LocalFileRangeResponse {
  const parsed = parseByteRange(input.range, input.size);
  const etag = fileEtag(input);
  if (parsed === 'invalid') {
    return {
      status: 416,
      range: null,
      contentLength: 0,
      headers: {
        'Accept-Ranges': 'bytes',
        'Content-Range': `bytes */${input.size}`,
      },
    };
  }

  const baseHeaders: Record<string, string> = {
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Last-Modified': input.mtime instanceof Date ? input.mtime.toUTCString() : new Date(0).toUTCString(),
  };
  if (parsed) {
    const length = parsed.end - parsed.start + 1;
    return {
      status: 206,
      range: parsed,
      contentLength: length,
      headers: {
        ...baseHeaders,
        'Content-Length': String(length),
        'Content-Range': `bytes ${parsed.start}-${parsed.end}/${input.size}`,
      },
    };
  }
  return {
    status: 200,
    range: null,
    contentLength: input.size,
    headers: {
      ...baseHeaders,
      'Content-Length': String(input.size),
    },
  };
}

/** Open the file stream for the resolved range (complete file when null). */
export function createRangeReadStream(filePath: string, range: ByteRange | null | undefined): ReadStream {
  return range
    ? createReadStream(filePath, { start: range.start, end: range.end })
    : createReadStream(filePath);
}
