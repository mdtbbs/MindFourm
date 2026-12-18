import {
  compareLatestPublishedVersions,
  orderVersionsWithLatestFirst,
  selectLatestPublishedVersion,
} from './resource-latest-version.util';

describe('resource latest published version selector', () => {
  const version = (id: number, extra: Record<string, unknown> = {}) => ({
    id, status: 'published', recommended: 0, public_id: `v-${id}`,
    published_at: new Date('2026-01-01'), created_at: new Date('2026-01-01'), revision: 1,
    ...extra,
  });

  it('prefers the latest_published_version_id pointer when it names a published row', () => {
    const older = version(1, { recommended: 1 });
    const pointed = version(2, { published_at: new Date('2025-01-01') });
    expect(selectLatestPublishedVersion({ latest_published_version_id: 2 }, [older, pointed])).toBe(pointed);
  });

  it('ignores a pointer to an unpublished or foreign row and falls back to the canonical order', () => {
    const recommended = version(1, { recommended: 1, published_at: new Date('2025-01-01') });
    const beta = version(2, { published_at: new Date('2026-01-01') });
    const pending = { ...version(3), status: 'pending_review', public_id: 'v-3' };
    expect(selectLatestPublishedVersion({ latest_published_version_id: 3 }, [beta, recommended, pending])).toBe(recommended);
  });

  it('orders by COALESCE(published_at, created_at), then revision, then id', () => {
    const nullPublished = version(1, { published_at: null, created_at: new Date('2026-05-01') });
    const olderPublished = version(2, { published_at: new Date('2026-04-01'), created_at: new Date('2026-04-01') });
    expect(selectLatestPublishedVersion({}, [olderPublished, nullPublished])).toBe(nullPublished);
    expect(compareLatestPublishedVersions(
      version(2, { published_at: new Date('2026-05-01'), revision: 2 }),
      version(1, { published_at: new Date('2026-05-01'), revision: 1 }),
    )).toBeLessThan(0);
    expect(selectLatestPublishedVersion({}, [
      version(1, { published_at: new Date('2026-05-01') }),
      version(2, { published_at: new Date('2026-05-01') }),
    ])?.id).toBe(2);
  });

  it('requires a public_id only when asked and orders version lists latest-first', () => {
    const noPublic = version(3, { public_id: null, published_at: new Date('2026-09-01') });
    const withPublic = version(1, { recommended: 0 });
    expect(selectLatestPublishedVersion({}, [noPublic, withPublic])).toBe(noPublic);
    expect(selectLatestPublishedVersion({}, [noPublic, withPublic], { requirePublicId: true })).toBe(withPublic);
    const ordered = orderVersionsWithLatestFirst({ latest_published_version_id: 2 }, [
      version(1, { recommended: 1 }), version(2, { published_at: new Date('2025-01-01') }),
    ]);
    expect(ordered.map((item) => item.id)).toEqual([2, 1]);
  });
});
