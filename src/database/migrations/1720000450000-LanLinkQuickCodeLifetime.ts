import { MigrationInterface, QueryRunner } from 'typeorm';
import { addColumnIfMissing, columnExists, tableExists } from './migration-utils';

/**
 * LanLink quick codes move from "valid until rotated" to short-lived,
 * single-use credentials.
 *
 * `expires_at` bounds the redemption window (configured by
 * LANLINK_QUICK_CODE_TTL_SECONDS, default 600s) and `consumed_at` records the
 * single successful validation. Rows written before this migration have no
 * expiry timestamp; they are backfilled to their creation time so they are
 * already expired instead of silently surviving as long-lived reusable
 * credentials. Users regenerate a code after deploy; no plaintext code exists
 * in the table to re-issue.
 */
export class LanLinkQuickCodeLifetime1720000450000 implements MigrationInterface {
  name = 'LanLinkQuickCodeLifetime1720000450000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await addColumnIfMissing(queryRunner, 'lanlink_quick_codes', 'expires_at', 'DATETIME NULL');
    await addColumnIfMissing(queryRunner, 'lanlink_quick_codes', 'consumed_at', 'DATETIME NULL');

    if (!(await tableExists(queryRunner, 'lanlink_quick_codes'))) return;
    if (!(await columnExists(queryRunner, 'lanlink_quick_codes', 'expires_at'))) return;

    // Idempotent: only rows that still lack an expiry timestamp are touched, so
    // rerunning the migration cannot shorten a freshly generated code's TTL.
    await queryRunner.query(
      `UPDATE \`lanlink_quick_codes\`
          SET \`expires_at\` = COALESCE(\`created_at\`, '1970-01-01 00:00:00')
        WHERE \`expires_at\` IS NULL`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const column of ['consumed_at', 'expires_at']) {
      if (await columnExists(queryRunner, 'lanlink_quick_codes', column)) {
        await queryRunner.query(`ALTER TABLE \`lanlink_quick_codes\` DROP COLUMN \`${column}\``);
      }
    }
  }
}
