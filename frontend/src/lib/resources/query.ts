import { RESOURCE_KINDS } from '../display-labels';

/**
 * Structured map/blueprint filters. The backend `QueryResourcesDto` owns the
 * values (`planet` string, `block` string, `width`/`height` integers 1..4096);
 * this module owns the single rule the UI and SSR share, so a URL can never
 * carry a condition the filter UI cannot show, remove, or have answered.
 *
 * Which kind can answer which condition is evidence, not symmetry:
 * - `map`: the renderer emits `planet` (from map rules) plus `width`/`height`.
 * - `schematic`: the renderer emits `block_types[*].name` — the only field the
 *   backend `block` filter matches — plus `width`/`height`. It has no persisted
 *   `planet`: `schematic-analyzer` projects no planet, `schematic_version_metadata`
 *   has no planet column, and the checked-in official `.msch` fixture carries no
 *   planet tag. A blueprint-side planet control would filter on a value that has
 *   no source, so blueprints do not expose it.
 */
export const MAP_FILTER_KEYS = ['planet', 'block', 'width', 'height'] as const;
export type MapFilterKey = (typeof MAP_FILTER_KEYS)[number];

/** The text-valued subset of MAP_FILTER_KEYS; planet is a select, not text. */
export const MAP_TEXT_FILTER_KEYS = ['block', 'width', 'height'] as const;
export type MapTextFilterKey = (typeof MAP_TEXT_FILTER_KEYS)[number];

/** The conditions each resource kind can actually answer. */
const KIND_FILTER_KEYS: Record<string, readonly MapFilterKey[]> = {
  map: ['planet', 'width', 'height'],
  schematic: ['block', 'width', 'height'],
};

/**
 * The subset of MAP_FILTER_KEYS a kind can query, empty for every other kind:
 * a hidden condition is removed from the URL rather than merely ignored.
 */
export function mapFilterKeys(kind?: string | null): readonly MapFilterKey[] {
  return (kind && KIND_FILTER_KEYS[kind]) || [];
}

/**
 * The text conditions a kind can commit, read from the same source as
 * `mapFilterKeys` so the submit path and the render path cannot drift apart.
 */
export function mapTextFilterKeys(kind?: string | null): readonly MapTextFilterKey[] {
  const allowed = mapFilterKeys(kind);
  return MAP_TEXT_FILTER_KEYS.filter((key) => allowed.includes(key));
}

export const MIN_MAP_DIMENSION = 1;
export const MAX_MAP_DIMENSION = 4096;
/** Mirrors `QueryResourcesDto`'s `@MaxLength(100)` on `block`. */
export const MAX_BLOCK_LENGTH = 100;
/** Mirrors `QueryResourcesDto`'s `@MaxLength(80)` on `planet`. */
export const MAX_PLANET_LENGTH = 80;

export type MapFilterValues = {
  planet?: string;
  block?: string;
  width?: number;
  height?: number;
};

/** True while the list is narrowed to a kind that exposes any map condition. */
export function isMapFilterKind(kind?: string | null): boolean {
  return mapFilterKeys(kind).length > 0;
}

/** True only for the kind whose renderer metadata answers the `block` filter. */
export function isBlockFilterKind(kind?: string | null): boolean {
  return mapFilterKeys(kind).includes('block');
}

/** Digits only: an empty, signed, fractional or out-of-range value is not a query. */
export function parseMapDimension(value?: string | null): number | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < MIN_MAP_DIMENSION || parsed > MAX_MAP_DIMENSION) return null;
  return parsed;
}

export function mapDimensionInvalid(value?: string | null): boolean {
  return value !== undefined && value !== null && String(value).trim() !== '' && parseMapDimension(value) === null;
}

/** A block name past the backend limit is rejected before it leaves the client. */
export function blockInvalid(value?: string | null): boolean {
  return value !== undefined && value !== null && String(value).trim().length > MAX_BLOCK_LENGTH;
}

/** A planet name past the backend limit is rejected before it leaves the client. */
export function planetInvalid(value?: string | null): boolean {
  return value !== undefined && value !== null && String(value).trim().length > MAX_PLANET_LENGTH;
}

export function parseMapFilters(
  kind: string | null | undefined,
  values: { planet?: string | null; block?: string | null; width?: string | null; height?: string | null },
): MapFilterValues {
  const allowed = mapFilterKeys(kind);
  if (!allowed.length) return {};
  const result: MapFilterValues = {};
  // Only the conditions this kind can answer survive, so a hand-edited or stale
  // URL parameter is dropped here instead of being sent to the API.
  if (allowed.includes('planet')) {
    const planet = values.planet?.trim();
    // Over-long is dropped, not truncated: the backend answers 400 and the
    // whole page would render its error state.
    if (planet && !planetInvalid(planet)) result.planet = planet;
  }
  if (allowed.includes('block')) {
    const block = values.block?.trim();
    // Over-long is dropped, not truncated: the backend answers 400 and the
    // whole page would render its error state.
    if (block && !blockInvalid(block)) result.block = block;
  }
  const width = parseMapDimension(values.width);
  if (width !== null) result.width = width;
  const height = parseMapDimension(values.height);
  if (height !== null) result.height = height;
  return result;
}

/**
 * Version-level Mod dependency conditions (Issue #70). The backend
 * `QueryResourcesDto` owns the values (`required_mods`/`excluded_mods`,
 * comma-separated canonical Mod IDs); this module owns which kind can answer
 * them and how a URL is normalised.
 *
 * Only `map` and `schematic` carry version-level dependency evidence, and the
 * backend ignores these keys for every other kind, so the URL rule matches
 * `KIND_FILTER_KEYS`: a condition the selected kind cannot answer is removed
 * instead of being forwarded as a dead filter.
 */
export const MOD_FILTER_KEYS = ['required_mods', 'excluded_mods'] as const;
export type ModFilterKey = (typeof MOD_FILTER_KEYS)[number];

/** Mirrors `QueryResourcesDto`'s `@MaxLength(600)` on both keys. */
export const MAX_MOD_FILTER_LENGTH = 600;

/** The kinds version-level Mod dependency facts exist for. */
export function isModFilterKind(kind?: string | null): boolean {
  return kind === 'map' || kind === 'schematic';
}

/** The Mod conditions a kind can answer, empty for every other kind. */
export function modFilterKeys(kind?: string | null): readonly ModFilterKey[] {
  return isModFilterKind(kind) ? MOD_FILTER_KEYS : [];
}

/**
 * One comma-separated condition as its tokens, trimmed and de-duplicated like
 * the backend resolver reads them. An empty token is not a condition: it is
 * dropped here and never reaches the URL.
 */
export function parseModList(value?: string | null): string[] {
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const item of String(value ?? '').split(',')) {
    const token = item.trim();
    const key = token.toLowerCase();
    if (!token || seen.has(key)) continue;
    seen.add(key);
    tokens.push(token);
  }
  return tokens;
}

/**
 * The canonical URL value for a token list. `null` means "no condition": an
 * empty list, or one whose joined length would exceed the backend limit and turn
 * the whole page into a 400 error state.
 */
export function modListValue(tokens: readonly string[]): string | null {
  const parsed = parseModList(tokens.join(','));
  if (!parsed.length) return null;
  const value = parsed.join(',');
  return value.length > MAX_MOD_FILTER_LENGTH ? null : value;
}

/**
 * Value-domain limits mirrored from `QueryResourcesDto` (`class-validator`).
 * The backend validates with `whitelist + forbidNonWhitelisted`: a key outside
 * the whitelist is a 400, and so is a value outside these limits. Dropping an
 * invalid value here turns a hand-edited or stale share link into a clean URL
 * instead of the whole page's error state.
 */
export const MAX_CONTENT_LANGUAGE_LENGTH = 16;
export const MAX_TAG_LENGTH = 80;
export const MAX_TAGS_LENGTH = 255;
export const MAX_AUTHOR_LENGTH = 100;
export const MAX_SUPPORTED_VERSION_LENGTH = 80;
export const MAX_COMPATIBILITY_LENGTH = 80;
export const MIN_RESOURCE_LIMIT = 1;
export const MAX_RESOURCE_LIMIT = 50;
export const RESOURCE_SORT_VALUES = [
  'created_at', 'updated_at', 'published_at', 'download_count', 'rating_average', 'rating_count',
] as const;

const RESOURCE_KIND_VALUES: readonly string[] = RESOURCE_KINDS.map(({ value }) => value);

function safePositiveInteger(raw: string, max?: number): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return null;
  if (max !== undefined && parsed > max) return null;
  return parsed;
}

function sanitizeResourceKind(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  return value && RESOURCE_KIND_VALUES.includes(value) ? value : null;
}

/** Value-domain rule for the scalar list keys (all except map/Mod conditions). */
function sanitizeListScalar(key: string, raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  switch (key) {
    case 'page': {
      const page = safePositiveInteger(trimmed);
      return page === null ? null : String(page);
    }
    case 'limit': {
      const limit = safePositiveInteger(trimmed, MAX_RESOURCE_LIMIT);
      return limit === null || limit < MIN_RESOURCE_LIMIT ? null : String(limit);
    }
    case 'category_id': {
      const categoryId = safePositiveInteger(trimmed);
      return categoryId === null ? null : String(categoryId);
    }
    case 'content_language':
      return trimmed.length <= MAX_CONTENT_LANGUAGE_LENGTH ? trimmed : null;
    case 'sort':
      return (RESOURCE_SORT_VALUES as readonly string[]).includes(trimmed) ? trimmed : null;
    case 'order': {
      const upper = trimmed.toUpperCase();
      return upper === 'ASC' || upper === 'DESC' ? upper : null;
    }
    case 'tag':
      return trimmed.length <= MAX_TAG_LENGTH ? trimmed : null;
    case 'tags':
      return trimmed.length <= MAX_TAGS_LENGTH ? trimmed : null;
    case 'author':
      return trimmed.length <= MAX_AUTHOR_LENGTH ? trimmed : null;
    case 'supported_version':
      return trimmed.length <= MAX_SUPPORTED_VERSION_LENGTH ? trimmed : null;
    case 'compatibility':
      return trimmed.length <= MAX_COMPATIBILITY_LENGTH ? trimmed : null;
    // cursor, status and search are free-form strings on the DTO: keep the
    // trimmed value, never reject it.
    default:
      return trimmed;
  }
}

/** One value-domain check shared by SSR canonicalisation and the API boundary. */
function sanitizeListQueryValue(key: string, raw: string): string | null {
  switch (key) {
    case 'resource_kind':
      return sanitizeResourceKind(raw);
    case 'planet': {
      const value = raw.trim();
      return value && !planetInvalid(value) ? value : null;
    }
    case 'block': {
      const value = raw.trim();
      return value && !blockInvalid(value) ? value : null;
    }
    case 'width':
    case 'height': {
      const dimension = parseMapDimension(raw);
      return dimension === null ? null : String(dimension);
    }
    case 'required_mods':
    case 'excluded_mods':
      return modListValue(parseModList(raw));
    default:
      return sanitizeListScalar(key, raw);
  }
}

const SCALAR_LIST_QUERY_KEYS = [
  'page', 'limit', 'cursor', 'category_id', 'search', 'content_language', 'status',
  'sort', 'order', 'tag', 'tags', 'author', 'supported_version', 'compatibility',
] as const;

/** Drops hidden and invalid conditions from an existing query. */
export function normalizeResourceFilterParams(input: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams(input);
  // Clean the kind first so a bogus kind cannot keep map/Mod conditions alive.
  const kind = sanitizeResourceKind(params.get('resource_kind'));
  if (kind === null) params.delete('resource_kind');
  else if (params.get('resource_kind') !== kind) params.set('resource_kind', kind);

  const kept = parseMapFilters(kind, {
    planet: params.get('planet'),
    block: params.get('block'),
    width: params.get('width'),
    height: params.get('height'),
  });
  for (const key of MAP_FILTER_KEYS) {
    const value = kept[key];
    if (value === undefined) params.delete(key);
    else params.set(key, String(value));
  }
  // Mod conditions follow the same rule as the map ones: the kind that answers
  // them is the only place they may survive, and an empty token list is not a
  // condition. Unknown tokens are kept — the backend answers them with an empty
  // result (D-D), and the filter UI shows every URL token as a removable chip.
  const modKeys = modFilterKeys(kind);
  for (const key of MOD_FILTER_KEYS) {
    const value = modKeys.includes(key) ? modListValue(parseModList(params.get(key))) : null;
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  for (const key of SCALAR_LIST_QUERY_KEYS) {
    const raw = params.get(key);
    if (raw === null) continue;
    const value = sanitizeListScalar(key, raw);
    if (value === null) params.delete(key);
    else if (value !== raw) params.set(key, value);
  }
  // Unknown keys (utm_source, ...) stay in the browser URL; `resourceListQuery`
  // is the whitelist boundary that keeps them off the API request.
  return params;
}

export function mergeResourceQuery(search: string, updates: Record<string, string | null>): string {
  const params = new URLSearchParams(search);
  for (const [key, value] of Object.entries(updates)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  return normalizeResourceFilterParams(params).toString();
}

/**
 * The query keys the backend's `QueryResourcesDto` accepts. The API validates
 * with `whitelist + forbidNonWhitelisted` (`main.ts`), so forwarding a key from
 * outside this list — a share link's `utm_source`, a typo — turns the whole page
 * into a 400 error state. Only these keys ever leave SSR.
 */
export const RESOURCE_LIST_QUERY_KEYS = [
  'page', 'limit', 'cursor', 'category_id', 'search', 'content_language', 'status',
  'sort', 'order', 'tag', 'tags', 'author', 'supported_version', 'compatibility',
  'resource_kind', 'planet', 'block', 'width', 'height', 'required_mods', 'excluded_mods',
] as const;

/**
 * Copies just the keys the list API understands, applying the same value-domain
 * rules as SSR canonicalisation. Unknown keys are left in the URL; invalid
 * values are dropped here too so a caller that skipped canonicalisation still
 * cannot turn the page into a 400 error state.
 */
export function resourceListQuery(input: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams();
  const kind = sanitizeResourceKind(input.get('resource_kind'));
  for (const key of RESOURCE_LIST_QUERY_KEYS) {
    const raw = input.get(key);
    if (!raw) continue;
    if (key === 'resource_kind') {
      if (kind !== null) params.set('resource_kind', kind);
      continue;
    }
    if ((MAP_FILTER_KEYS as readonly string[]).includes(key) && !mapFilterKeys(kind).includes(key as MapFilterKey)) continue;
    if ((MOD_FILTER_KEYS as readonly string[]).includes(key) && !modFilterKeys(kind).includes(key as ModFilterKey)) continue;
    const value = sanitizeListQueryValue(key, raw);
    if (value !== null && value !== '') params.set(key, value);
  }
  return params;
}
