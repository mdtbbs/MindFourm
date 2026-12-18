/**
 * Single source of truth for "the latest published version" of a Resource.
 *
 * Every public reader (Web detail/download, V1 detail/manifest, game-content
 * and Resource Center V2) must agree on which published row is the default
 * release. The canonical tie-break is the same selector the V2 API and the
 * Mod dependency list filter use:
 *
 *   recommended DESC, COALESCE(published_at, created_at) DESC,
 *   revision DESC, id DESC
 *
 * The `resources.latest_published_version_id` pointer stays authoritative
 * when it names a published row of the same resource: it is what the bare
 * download path streams and what merge/list code keeps in sync through
 * `ResourceAggregateService.refreshLatestPublishedVersion`. When the pointer
 * is missing or stale (legacy rows, withdrawn versions), the canonical order
 * above picks the replacement instead of letting each caller invent its own
 * ordering.
 */

export const LATEST_PUBLISHED_VERSION_ORDER_SQL =
  'recommended DESC, COALESCE(published_at, created_at) DESC, revision DESC, id DESC';

/** TypeORM `find()` order object for the same canonical order (minus COALESCE). */
export const LATEST_PUBLISHED_VERSION_ORDER_OBJECT = {
  recommended: 'DESC' as const,
  published_at: 'DESC' as const,
  created_at: 'DESC' as const,
  revision: 'DESC' as const,
  id: 'DESC' as const,
};

export type LatestPublishedVersionCandidate = {
  id: number;
  status?: string | null;
  recommended?: number | boolean | null;
  published_at?: Date | string | null;
  created_at?: Date | string | null;
  revision?: number | null;
  public_id?: string | null;
};

function timestampValue(value: Date | string | null | undefined): number {
  if (value == null) return 0;
  const parsed = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function sortTimestamp(version: LatestPublishedVersionCandidate): number {
  const published = timestampValue(version.published_at);
  return published > 0 ? published : timestampValue(version.created_at);
}

/** Negative when `a` ranks before `b` in the canonical latest-first order. */
export function compareLatestPublishedVersions(
  a: LatestPublishedVersionCandidate,
  b: LatestPublishedVersionCandidate,
): number {
  const recommended = Number(Boolean(Number(b.recommended))) - Number(Boolean(Number(a.recommended)));
  if (recommended !== 0) return recommended;
  const timestamp = sortTimestamp(b) - sortTimestamp(a);
  if (timestamp !== 0) return timestamp;
  const revision = (Number(b.revision) || 0) - (Number(a.revision) || 0);
  if (revision !== 0) return revision;
  return (Number(b.id) || 0) - (Number(a.id) || 0);
}

/**
 * Pick the latest published version among `versions`.
 *
 * `resource.latest_published_version_id` wins when it points at one of the
 * published candidates (and, with `requirePublicId`, at one that can be
 * addressed by public UUID). Otherwise the canonical order decides.
 */
export function selectLatestPublishedVersion<
  T extends LatestPublishedVersionCandidate,
  R extends { latest_published_version_id?: number | null } = { latest_published_version_id?: number | null },
>(
  resource: R,
  versions: readonly T[],
  options: { requirePublicId?: boolean } = {},
): T | null {
  const published = versions.filter((version) =>
    version.status === 'published'
    && (!options.requirePublicId || (typeof version.public_id === 'string' && version.public_id.length > 0)),
  );
  if (!published.length) return null;
  const pointer = resource?.latest_published_version_id;
  if (pointer != null) {
    const pointed = published.find((version) => Number(version.id) === Number(pointer));
    if (pointed) return pointed;
  }
  return [...published].sort(compareLatestPublishedVersions)[0] ?? null;
}

/**
 * Latest-first ordering for version lists: the selected latest published row
 * comes first, every other published version follows in canonical order, then
 * the remaining (unpublished) rows in canonical order.
 */
export function orderVersionsWithLatestFirst<
  T extends LatestPublishedVersionCandidate,
  R extends { latest_published_version_id?: number | null } = { latest_published_version_id?: number | null },
>(resource: R, versions: readonly T[], options: { requirePublicId?: boolean } = {}): T[] {
  const latest = selectLatestPublishedVersion(resource, versions, options);
  const remaining = versions.filter((version) => version !== latest);
  return latest ? [latest, ...remaining.sort(compareLatestPublishedVersions)] : [...remaining.sort(compareLatestPublishedVersions)];
}
