import { ResourceAggregateService } from './resource-aggregate.service';

describe('ResourceAggregateService', () => {
  describe('validateFileIntegrity', () => {
    const service = new ResourceAggregateService(
      {} as any,
      {} as any,
    );

    it('accepts managed + verified', () => {
      expect(service.validateFileIntegrity('managed', 'verified')).toBe(true);
    });

    it('accepts managed + unverified_legacy', () => {
      expect(service.validateFileIntegrity('managed', 'unverified_legacy')).toBe(true);
    });

    it('accepts mfl + unverified_legacy', () => {
      expect(service.validateFileIntegrity('mfl', 'unverified_legacy')).toBe(true);
    });

    it('accepts external + unverified_legacy', () => {
      expect(service.validateFileIntegrity('external', 'unverified_legacy')).toBe(true);
    });

    it('rejects external + verified (external files cannot be verified)', () => {
      expect(service.validateFileIntegrity('external', 'verified')).toBe(false);
    });

    it('rejects unknown delivery mode', () => {
      expect(service.validateFileIntegrity('torrent', 'verified')).toBe(false);
    });
  });

  describe('resolveLatestPublishedVersion', () => {
    it('selects the canonical latest published version (recommended, then COALESCE date, revision, id)', async () => {
      const recommendedOld = { id: 5, status: 'published', recommended: 1, published_at: new Date('2026-07-01') };
      const newerBeta = { id: 6, status: 'published', recommended: 0, published_at: new Date('2026-08-01') };
      const versionRepo = {
        find: jest.fn().mockResolvedValue([newerBeta, recommendedOld]),
      };
      const service = new ResourceAggregateService({} as any, versionRepo as any);

      const result = await service.resolveLatestPublishedVersion(1);

      expect(result).toBe(recommendedOld);
      expect(versionRepo.find).toHaveBeenCalledWith({
        where: { resource_id: 1, status: 'published' },
        order: {
          recommended: 'DESC', published_at: 'DESC', created_at: 'DESC',
          revision: 'DESC', id: 'DESC',
        },
      });
    });

    it('falls back to COALESCE(published_at, created_at) when published_at is null', async () => {
      const legacy = { id: 5, status: 'published', recommended: 0, published_at: null, created_at: new Date('2026-09-01') };
      const older = { id: 4, status: 'published', recommended: 0, published_at: new Date('2026-08-01'), created_at: new Date('2026-08-01') };
      const service = new ResourceAggregateService({} as any, { find: jest.fn().mockResolvedValue([older, legacy]) } as any);

      await expect(service.resolveLatestPublishedVersion(1)).resolves.toBe(legacy);
    });

    it('returns null when no published version exists', async () => {
      const versionRepo = { find: jest.fn().mockResolvedValue([]) };
      const service = new ResourceAggregateService({} as any, versionRepo as any);

      const result = await service.resolveLatestPublishedVersion(1);

      expect(result).toBeNull();
    });
  });

  describe('refreshLatestPublishedVersion', () => {
    it('updates the resource with the new latest version id', async () => {
      const mockVersion = { id: 5, status: 'published' };
      const versionRepo = { find: jest.fn().mockResolvedValue([mockVersion]) };
      const resourceRepo = { update: jest.fn().mockResolvedValue({ affected: 1 }) };
      const service = new ResourceAggregateService(resourceRepo as any, versionRepo as any);

      const result = await service.refreshLatestPublishedVersion(1);

      expect(result).toBe(mockVersion);
      expect(resourceRepo.update).toHaveBeenCalledWith(1, { latest_published_version_id: 5 });
    });

    it('supports a transaction executor for the review/delete paths', async () => {
      const mockVersion = { id: 6, status: 'published', recommended: 0, published_at: new Date('2026-09-01') };
      const executor = {
        query: jest.fn().mockResolvedValue([mockVersion]),
        update: jest.fn().mockResolvedValue(undefined),
      };
      const service = new ResourceAggregateService({} as any, {} as any);

      await expect(service.refreshLatestPublishedVersion(1, executor as any)).resolves.toBe(mockVersion);
      expect(executor.query).toHaveBeenCalledWith(`SELECT * FROM resource_versions WHERE resource_id = ? AND status = 'published'`, [1]);
      expect(executor.update).toHaveBeenCalledWith(expect.anything(), { id: 1 }, { latest_published_version_id: 6 });
    });

    it('sets latest_published_version_id to null when no versions remain', async () => {
      const versionRepo = { find: jest.fn().mockResolvedValue([]) };
      const resourceRepo = { update: jest.fn().mockResolvedValue({ affected: 1 }) };
      const service = new ResourceAggregateService(resourceRepo as any, versionRepo as any);

      const result = await service.refreshLatestPublishedVersion(1);

      expect(result).toBeNull();
      expect(resourceRepo.update).toHaveBeenCalledWith(1, { latest_published_version_id: null });
    });
  });
});
