import { FindOperator } from 'typeorm';
import { LanLinkQuickCodeService } from './lanlink-quick-code.service';

function createRepositoryMock() {
  let records: any[] = [];
  let nextId = 1;

  const matches = (record: any, where: Record<string, any>) => Object.entries(where).every(([key, expected]) => {
    if (expected instanceof FindOperator) {
      if (expected.type === 'isNull') return record[key] === null || record[key] === undefined;
      if (expected.type === 'moreThan') {
        return record[key] !== null
          && record[key] !== undefined
          && new Date(record[key]).getTime() > new Date(expected.value as any).getTime();
      }
      throw new Error(`unsupported FindOperator in mock: ${expected.type}`);
    }
    return record[key] === expected;
  });

  return {
    findOne: jest.fn(async (opts: any) => {
      const record = records.find((item) => matches(item, opts.where || {}));
      if (!record) return null;
      if (opts.relations?.includes('user')) {
        return { ...record, user: record.user };
      }
      return { ...record };
    }),
    exist: jest.fn(async (opts: any) => records.some((item) => matches(item, opts.where || {}))),
    create: jest.fn((value: any) => ({ ...value })),
    save: jest.fn(async (value: any) => {
      const now = new Date('2026-07-29T00:00:00.000Z');
      const record = {
        ...value,
        id: value.id || nextId++,
        created_at: value.created_at || now,
        updated_at: now,
      };
      if (!record.user) {
        record.user = {
          id: record.user_id,
          mindauth_id: 1000 + record.user_id,
          username: `user-${record.user_id}`,
          email: `user-${record.user_id}@example.com`,
          avatar_url: null,
          role: 'user',
          phone_verified: true,
          phone_verified_at: now,
        };
      }
      const index = records.findIndex((item) => item.id === record.id || item.user_id === record.user_id);
      if (index >= 0) records[index] = record;
      else records.push(record);
      return { ...record };
    }),
    // Atomic conditional UPDATE: the whole check-and-write happens without an
    // await, just like a single InnoDB UPDATE ... WHERE statement.
    update: jest.fn(async (criteria: any, patch: any) => {
      const record = records.find((item) => matches(item, criteria));
      if (!record) return { affected: 0 };
      Object.assign(record, patch);
      return { affected: 1 };
    }),
    records: () => records,
  };
}

function createConfigMock(ttlSeconds: number | undefined = 600) {
  return {
    get: jest.fn((key: string) => (key === 'lanlink.quickCodeTtlSeconds' ? ttlSeconds : undefined)),
  };
}

describe('LanLinkQuickCodeService', () => {
  const createService = (ttlSeconds: number | undefined = 600) => {
    const codeRepository = createRepositoryMock();
    const userRepository = { findOne: jest.fn() };
    const config = createConfigMock(ttlSeconds);
    return {
      codeRepository,
      userRepository,
      config,
      service: new LanLinkQuickCodeService(codeRepository as any, userRepository as any, config as any),
    };
  };

  it('generates a distinct LL login code and stores only its hash metadata', async () => {
    const { codeRepository: repo, service } = createService();

    const before = Date.now();
    const result = await service.generateForUser(7);
    const after = Date.now();

    expect(result.code).toMatch(/^LL-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(result.code.startsWith('MDT-')).toBe(false);
    expect(result.status.enabled).toBe(true);
    expect(result.status.token_version).toBe(1);
    expect(result.status.consumed_at).toBeNull();
    expect(result.status.expires_at).toBeInstanceOf(Date);
    expect(result.status.expires_at!.getTime()).toBeGreaterThanOrEqual(before + 600_000);
    expect(result.status.expires_at!.getTime()).toBeLessThanOrEqual(after + 600_000);

    const stored = repo.records()[0];
    expect(stored.user_id).toBe(7);
    expect(stored.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.code_hash).not.toContain(result.code);
    expect(stored.code_prefix).toBe(result.code.slice(0, 7));
  });

  it('honours LANLINK_QUICK_CODE_TTL_SECONDS and falls back to the default', async () => {
    const short = createService(120);
    const generated = await short.service.generateForUser(8);
    expect(generated.status.expires_at!.getTime() - Date.now()).toBeLessThanOrEqual(121_000);
    expect(generated.status.expires_at!.getTime() - Date.now()).toBeGreaterThan(100_000);

    const fallback = createService(undefined);
    const defaulted = await fallback.service.generateForUser(8);
    expect(defaulted.status.expires_at!.getTime() - Date.now()).toBeGreaterThan(590_000);
  });

  it('validates normalized codes once and consumes the code atomically', async () => {
    const { service, codeRepository: repo } = createService();
    const generated = await service.generateForUser(3);

    const result = await service.validate(generated.code.toLowerCase().replace(/-/g, ' '));

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.user.id).toBe(3);
      expect(result.code.use_count).toBe(1);
      expect(result.code.last_used_at).toBeInstanceOf(Date);
      expect(result.code.consumed_at).toBeInstanceOf(Date);
      expect(result.code.enabled).toBe(false);
    }
    // The stored row is marked consumed and disabled in the same UPDATE.
    expect(repo.records()[0].consumed_at).toBeInstanceOf(Date);
    expect(repo.records()[0].enabled).toBe(false);
    expect(repo.update).toHaveBeenCalledWith(
      expect.objectContaining({
        id: repo.records()[0].id,
        enabled: true,
      }),
      expect.objectContaining({ enabled: false, use_count: 1 }),
    );

    const second = await service.validate(generated.code);
    expect(second).toEqual({ valid: false, reason: 'consumed' });
    expect(repo.records()[0].use_count).toBe(1);
  });

  it('allows exactly one winner when two validations race', async () => {
    const { service } = createService();
    const generated = await service.generateForUser(11);

    const results = await Promise.all([
      service.validate(generated.code),
      service.validate(generated.code),
    ]);

    const successes = results.filter((result) => result.valid);
    expect(successes).toHaveLength(1);
    const failures = results.filter((result) => !result.valid);
    expect(failures).toEqual([{ valid: false, reason: 'consumed' }]);
  });

  it('rejects expired codes, including pre-migration rows without expires_at', async () => {
    const { service, codeRepository: repo } = createService();
    const generated = await service.generateForUser(4);
    repo.records()[0].expires_at = new Date(Date.now() - 1000);

    await expect(service.validate(generated.code)).resolves.toEqual({ valid: false, reason: 'expired' });
    expect(repo.records()[0].enabled).toBe(true);
    expect(repo.records()[0].consumed_at).toBeNull();

    repo.records()[0].expires_at = null;
    await expect(service.validate(generated.code)).resolves.toEqual({ valid: false, reason: 'expired' });
  });

  it('rotates forgotten codes and invalidates disabled codes', async () => {
    const { service } = createService();
    const first = await service.generateForUser(5);
    const second = await service.generateForUser(5);

    expect(second.status.token_version).toBe(2);
    expect(second.code).not.toBe(first.code);
    expect(second.status.consumed_at).toBeNull();
    expect(second.status.expires_at).toBeInstanceOf(Date);
    expect(await service.validate(first.code)).toEqual({ valid: false, reason: 'invalid' });

    await service.disableForUser(5);
    expect(await service.validate(second.code)).toEqual({ valid: false, reason: 'invalid' });
  });

  it('reads the latest forum phone verification status for token refresh', async () => {
    const { service, userRepository } = createService();
    userRepository.findOne.mockResolvedValue({ id: 9, username: 'user-9', phone_verified: true });

    await expect(service.getUserStatus(9)).resolves.toMatchObject({ id: 9, phone_verified: true });
    expect(userRepository.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 9 } }));
  });
});
