import { ResourceVersionStoragePreviews1720000310000 } from './1720000310000-ResourceVersionStoragePreviews';

function probeQuery(columnsPresent: boolean) {
  return jest.fn(async (sql: string) => {
    if (sql.includes('information_schema.tables')) return [{ 1: 1 }];
    if (sql.includes('information_schema.columns')) return columnsPresent ? [{ 1: 1 }] : [];
    return [];
  });
}

describe('ResourceVersionStoragePreviews migration', () => {
  it('adds nullable version and draft RES references while preserving historical keys', async () => {
    const query = probeQuery(false);
    await new ResourceVersionStoragePreviews1720000310000().up({ query } as any);
    const sql = query.mock.calls.map(([statement]) => statement).join('\n');
    expect(sql).toContain('ALTER TABLE `resource_versions`');
    expect(sql).toContain('`renderer_preview_object_id` VARCHAR(128) NULL');
    expect(sql).toContain('`renderer_preview_binding_id` VARCHAR(128) NULL');
    expect(sql).toContain('ALTER TABLE `resource_upload_drafts`');
    expect(sql).toContain('`preview_object_id` VARCHAR(128) NULL');
    expect(sql).toContain('`preview_binding_id` VARCHAR(128) NULL');
    expect(sql).not.toContain('DROP');
    expect(sql).not.toContain('preview_key');
  });

  it('is idempotent when the baseline synchronize path already created the columns', async () => {
    const query = probeQuery(true);
    await new ResourceVersionStoragePreviews1720000310000().up({ query } as any);
    const sql = query.mock.calls.map(([statement]) => statement).join('\n');
    expect(sql).not.toContain('ADD COLUMN');
  });

  it('reverts only newly added references', async () => {
    const query = jest.fn().mockResolvedValue([]);
    await new ResourceVersionStoragePreviews1720000310000().down({ query } as any);
    const sql = query.mock.calls.map(([statement]) => statement).join('\n');
    expect(sql).toContain('DROP COLUMN renderer_preview_object_id');
    expect(sql).toContain('DROP COLUMN renderer_preview_binding_id');
    expect(sql).toContain('DROP COLUMN preview_object_id');
    expect(sql).toContain('DROP COLUMN preview_binding_id');
    expect(sql).not.toContain('preview_key');
  });
});
