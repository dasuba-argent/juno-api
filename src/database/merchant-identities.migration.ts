import type { MigrationInterface, QueryRunner } from 'typeorm';

export class MerchantIdentities1796173200000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS merchant_identities (
        merchant_id CHAR(36) PRIMARY KEY,
        issuer VARBINARY(1020) NOT NULL,
        subject VARBINARY(1020) NOT NULL,
        UNIQUE (issuer, subject),
        FOREIGN KEY (merchant_id) REFERENCES merchant_signups(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin ROW_FORMAT=DYNAMIC
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS merchant_identities');
  }
}
