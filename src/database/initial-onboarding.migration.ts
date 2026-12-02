import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialOnboarding1764590400000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE lenders (
        id uuid PRIMARY KEY,
        slug varchar(60) NOT NULL UNIQUE,
        name varchar(160) NOT NULL
      );

      CREATE TABLE lender_api_keys (
        id varchar(16) PRIMARY KEY,
        lender_id uuid NOT NULL REFERENCES lenders(id),
        hash varchar(64) NOT NULL,
        expires_at timestamptz NOT NULL,
        revoked_at timestamptz,
        UNIQUE (id, lender_id)
      );

      CREATE TABLE merchant_invites (
        id uuid PRIMARY KEY,
        lender_id uuid NOT NULL REFERENCES lenders(id),
        token_hash varchar(64) NOT NULL UNIQUE,
        mobile varchar(13) NOT NULL,
        expires_at timestamptz NOT NULL,
        UNIQUE (id, lender_id)
      );

      CREATE TABLE merchant_signups (
        id uuid PRIMARY KEY,
        invite_id uuid NOT NULL,
        lender_id uuid NOT NULL,
        full_name varchar(160) NOT NULL,
        store_name varchar(160) NOT NULL,
        store_address varchar(500) NOT NULL,
        mobile varchar(13) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        approved_at timestamptz,
        approved_by_key_id varchar(16),
        CONSTRAINT merchant_signups_invite_unique UNIQUE (invite_id),
        CONSTRAINT merchant_signups_mobile_unique UNIQUE (mobile),
        FOREIGN KEY (invite_id, lender_id) REFERENCES merchant_invites(id, lender_id),
        FOREIGN KEY (approved_by_key_id, lender_id) REFERENCES lender_api_keys(id, lender_id),
        CHECK ((approved_at IS NULL) = (approved_by_key_id IS NULL))
      );

      CREATE INDEX merchant_signups_lender_page ON merchant_signups (lender_id, id);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE merchant_signups;
      DROP TABLE merchant_invites;
      DROP TABLE lender_api_keys;
      DROP TABLE lenders;
    `);
  }
}
