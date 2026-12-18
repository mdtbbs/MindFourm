import { LanLinkQuickCodeLifetime1720000450000 } from './1720000450000-LanLinkQuickCodeLifetime';

describe('LanLinkQuickCodeLifetime1720000450000', () => {
  const buildQueryRunner = ({ columns = ['expires_at', 'consumed_at'] as string[] } = {}) => {
    const present = new Set(columns);
    return {
      present,
      query: jest.fn(async (sql: string, parameters: unknown[] = []) => {
        const statement = String(sql);
        if (statement.includes('information_schema.tables')) return [{ 1: 1 }];
        if (statement.includes('information_schema.columns')) {
          return present.has(String(parameters[1])) ? [{ 1: 1 }] : [];
        }
        if (statement.includes('ADD COLUMN `expires_at`')) present.add('expires_at');
        if (statement.includes('ADD COLUMN `consumed_at`')) present.add('consumed_at');
        if (statement.includes('DROP COLUMN `expires_at`')) present.delete('expires_at');
        if (statement.includes('DROP COLUMN `consumed_at`')) present.delete('consumed_at');
        return [{ affectedRows: 0 }];
      }),
    };
  };

  it('adds expires_at and consumed_at columns and expires pre-existing codes fail-closed', async () => {
    const runner = buildQueryRunner({ columns: [] });
    await new LanLinkQuickCodeLifetime1720000450000().up(runner as any);

    const statements = runner.query.mock.calls.map(([sql]) => String(sql));
    expect(statements.some((sql) => sql.includes('ADD COLUMN `expires_at` DATETIME NULL'))).toBe(true);
    expect(statements.some((sql) => sql.includes('ADD COLUMN `consumed_at` DATETIME NULL'))).toBe(true);

    const backfill = statements.find((sql) => sql.includes('UPDATE `lanlink_quick_codes`'));
    expect(backfill).toBeDefined();
    expect(backfill).toContain('expires_at');
    expect(backfill).toContain('created_at');
    expect(backfill).toContain('WHERE `expires_at` IS NULL');
  });

  it('is idempotent when the columns already exist', async () => {
    const runner = buildQueryRunner();
    await new LanLinkQuickCodeLifetime1720000450000().up(runner as any);

    const statements = runner.query.mock.calls.map(([sql]) => String(sql));
    expect(statements.some((sql) => sql.includes('ADD COLUMN'))).toBe(false);
    // The backfill is guarded by IS NULL, so rerunning cannot touch fresh codes.
    expect(statements.filter((sql) => sql.includes('UPDATE `lanlink_quick_codes`'))).toHaveLength(1);
  });

  it('drops the new columns on rollback', async () => {
    const runner = buildQueryRunner();
    await new LanLinkQuickCodeLifetime1720000450000().down(runner as any);

    const statements = runner.query.mock.calls.map(([sql]) => String(sql));
    expect(statements).toContain('ALTER TABLE `lanlink_quick_codes` DROP COLUMN `consumed_at`');
    expect(statements).toContain('ALTER TABLE `lanlink_quick_codes` DROP COLUMN `expires_at`');
  });
});
