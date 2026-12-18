import { ResourceVersionDependencyTargetIndex1720000460000 } from './1720000460000-ResourceVersionDependencyTargetIndex';

function makeRunner(options: { table?: boolean; index?: boolean; fk?: boolean } = {}) {
  const statements: string[] = [];
  const query = jest.fn(async (sql: string, parameters: unknown[] = []) => {
    if (sql.includes('information_schema.tables')) return options.table === false ? [] : [{ exists: 1 }];
    if (sql.includes('information_schema.statistics')) return options.index ? [{ exists: 1 }] : [];
    if (sql.includes('information_schema.key_column_usage')) return options.fk ? [{ exists: 1 }] : [];
    if (sql.includes('information_schema.columns')) return [{ exists: 1 }];
    statements.push(sql);
    return [];
  });
  return { runner: { query } as any, statements };
}

describe('ResourceVersionDependencyTargetIndex1720000460000', () => {
  it('creates the legacy target index when the table exists and no index is present', async () => {
    const { runner, statements } = makeRunner();
    await new ResourceVersionDependencyTargetIndex1720000460000().up(runner);
    expect(statements.join('\n')).toContain('CREATE INDEX `idx_rv_dependencies_target` ON `resource_version_dependencies` (`target_resource_id`)');
  });

  it('is idempotent when the index already exists or the table is absent', async () => {
    const existing = makeRunner({ index: true });
    await new ResourceVersionDependencyTargetIndex1720000460000().up(existing.runner);
    expect(existing.statements).toEqual([]);

    const missing = makeRunner({ table: false });
    await new ResourceVersionDependencyTargetIndex1720000460000().up(missing.runner);
    expect(missing.statements).toEqual([]);
  });

  it('drops the index on revert when no foreign key relies on it', async () => {
    const { runner, statements } = makeRunner({ index: true });
    await new ResourceVersionDependencyTargetIndex1720000460000().down(runner);
    expect(statements.join('\n')).toContain('DROP INDEX `idx_rv_dependencies_target` ON `resource_version_dependencies`');
  });

  it('keeps the index on revert when a foreign key depends on target_resource_id', async () => {
    const { runner, statements } = makeRunner({ index: true, fk: true });
    await new ResourceVersionDependencyTargetIndex1720000460000().down(runner);
    expect(statements.join('\n')).not.toContain('DROP INDEX');
  });
});
