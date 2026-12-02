import type { MigrationInterface, QueryRunner } from 'typeorm';
import { runMigrationStatements } from './mysql-migration.js';

export class InitialOnboarding1764590400000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await runMigrationStatements(
      queryRunner,
      `
      CREATE TABLE IF NOT EXISTS lenders (
        id CHAR(36) PRIMARY KEY,
        slug VARCHAR(60) NOT NULL UNIQUE,
        name VARCHAR(160) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

      CREATE TABLE IF NOT EXISTS lender_api_keys (
        id VARCHAR(16) PRIMARY KEY,
        lender_id CHAR(36) NOT NULL,
        hash VARCHAR(64) NOT NULL,
        expires_at DATETIME(3) NOT NULL,
        revoked_at DATETIME(3),
        UNIQUE (id, lender_id),
        FOREIGN KEY (lender_id) REFERENCES lenders(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

      CREATE TABLE IF NOT EXISTS merchant_invites (
        id CHAR(36) PRIMARY KEY,
        lender_id CHAR(36) NOT NULL,
        token_hash VARCHAR(64) NOT NULL UNIQUE,
        mobile VARCHAR(13) NOT NULL,
        expires_at DATETIME(3) NOT NULL,
        UNIQUE (id, lender_id),
        FOREIGN KEY (lender_id) REFERENCES lenders(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

      CREATE TABLE IF NOT EXISTS merchant_signups (
        id CHAR(36) PRIMARY KEY,
        invite_id CHAR(36) NOT NULL,
        lender_id CHAR(36) NOT NULL,
        full_name VARCHAR(160) NOT NULL,
        store_name VARCHAR(160) NOT NULL,
        store_address VARCHAR(500) NOT NULL,
        mobile VARCHAR(13) NOT NULL,
        created_at DATETIME(3) NOT NULL,
        approved_at DATETIME(3),
        approved_by_key_id VARCHAR(16),
        UNIQUE KEY merchant_signups_invite_unique (invite_id),
        UNIQUE KEY merchant_signups_mobile_unique (mobile),
        KEY merchant_signups_lender_page (lender_id, id),
        FOREIGN KEY (invite_id, lender_id) REFERENCES merchant_invites(id, lender_id),
        FOREIGN KEY (approved_by_key_id, lender_id) REFERENCES lender_api_keys(id, lender_id),
        CHECK ((approved_at IS NULL) = (approved_by_key_id IS NULL))
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
    `,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await runMigrationStatements(
      queryRunner,
      `
      DROP TABLE IF EXISTS merchant_signups;
      DROP TABLE IF EXISTS merchant_invites;
      DROP TABLE IF EXISTS lender_api_keys;
      DROP TABLE IF EXISTS lenders;
    `,
    );
  }
}
