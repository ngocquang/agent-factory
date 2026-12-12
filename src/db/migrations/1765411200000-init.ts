import type { MigrationInterface, QueryRunner } from "typeorm";

export class Init1765411200000 implements MigrationInterface {
  name = "Init1765411200000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE tickets (
        id INT NOT NULL AUTO_INCREMENT,
        title VARCHAR(255) NOT NULL,
        body TEXT NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'todo',
        completion JSON NULL,
        createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (id),
        KEY idx_tickets_status_id (status, id)
      ) ENGINE=InnoDB
    `);
    await queryRunner.query(`
      CREATE TABLE tasks (
        id INT NOT NULL AUTO_INCREMENT,
        ticketId INT NOT NULL,
        seq INT NOT NULL,
        title VARCHAR(255) NOT NULL,
        spec TEXT NOT NULL,
        dependsOn JSON NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'queued',
        reworkCount INT NOT NULL DEFAULT 0,
        branch VARCHAR(255) NULL,
        prNumber INT NULL,
        lastFailure TEXT NULL,
        result JSON NULL,
        createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (id),
        UNIQUE KEY uq_tasks_ticket_seq (ticketId, seq),
        KEY idx_tasks_status (status),
        CONSTRAINT fk_tasks_ticket FOREIGN KEY (ticketId) REFERENCES tickets (id) ON DELETE CASCADE
      ) ENGINE=InnoDB
    `);
    await queryRunner.query(`
      CREATE TABLE events (
        id VARCHAR(36) NOT NULL,
        ticketId INT NOT NULL,
        taskId INT NULL,
        type VARCHAR(64) NOT NULL,
        payload JSON NOT NULL,
        createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (id),
        KEY idx_events_ticket (ticketId, createdAt)
      ) ENGINE=InnoDB
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("DROP TABLE events");
    await queryRunner.query("DROP TABLE tasks");
    await queryRunner.query("DROP TABLE tickets");
  }
}
