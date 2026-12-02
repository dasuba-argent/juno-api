import type { MigrationInterface, QueryRunner } from 'typeorm';

export class MerchantIdentities1796173200000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE merchant_identities (
        merchant_id uuid PRIMARY KEY REFERENCES merchant_signups(id),
        issuer varchar(255) NOT NULL,
        subject varchar(255) NOT NULL,
        UNIQUE (issuer, subject)
      );
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE merchant_identities');
  }
}
