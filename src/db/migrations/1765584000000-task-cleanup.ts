import type { MigrationInterface, QueryRunner } from "typeorm";

export class TaskCleanup1765584000000 implements MigrationInterface {
  name = "TaskCleanup1765584000000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE tasks ADD COLUMN cleanupPending TINYINT(1) NOT NULL DEFAULT 0 AFTER result");
    await queryRunner.query(
      "UPDATE tasks SET cleanupPending = 1 WHERE status IN ('failed', 'reverted') AND branch IS NOT NULL",
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE tasks DROP COLUMN cleanupPending");
  }
}
