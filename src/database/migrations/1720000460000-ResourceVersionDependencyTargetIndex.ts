import { MigrationInterface, QueryRunner } from 'typeorm';
import { createIndexIfMissing, dropIndexIfPresent, foreignKeyOnColumnExists, tableExists } from './migration-utils';

/**
 * Legacy `resource_version_dependencies.target_resource_id` index (Issue #85
 * 增补项 7). The modern table already indexes its target pointer
 * (`idx_resource_dependencies_target`), while the merge/collision remap and
 * target lookups on the legacy table fell back to a full index scan. Purely
 * additive and idempotent, matching ForumPerformance's helpers.
 */
export class ResourceVersionDependencyTargetIndex1720000460000 implements MigrationInterface {
  name = 'ResourceVersionDependencyTargetIndex1720000460000';

  async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await tableExists(queryRunner, 'resource_version_dependencies'))) return;
    await createIndexIfMissing(queryRunner, 'resource_version_dependencies', 'idx_rv_dependencies_target', ['target_resource_id']);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await tableExists(queryRunner, 'resource_version_dependencies'))) return;
    // MySQL refuses to drop an index that still backs a foreign key on
    // target_resource_id (ER_DROP_INDEX_FK). The FK was created by TypeORM
    // synchronization or an older migration and is authoritative; leave the
    // supporting index in place instead of breaking referential integrity.
    if (await foreignKeyOnColumnExists(queryRunner, 'resource_version_dependencies', 'target_resource_id')) return;
    await dropIndexIfPresent(queryRunner, 'resource_version_dependencies', 'idx_rv_dependencies_target');
  }
}
