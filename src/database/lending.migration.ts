import type { MigrationInterface, QueryRunner } from 'typeorm';
import { runMigrationStatements } from './mysql-migration.js';

export class Lending1796176800000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await runMigrationStatements(
      queryRunner,
      `
      CREATE TABLE IF NOT EXISTS lender_loan_terms (
        lender_id CHAR(36) PRIMARY KEY,
        maximum_principal_centavos INT NOT NULL CHECK (maximum_principal_centavos > 0),
        daily_deduction_basis_points SMALLINT NOT NULL CHECK (daily_deduction_basis_points BETWEEN 1 AND 10000),
        FOREIGN KEY (lender_id) REFERENCES lenders(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

      CREATE TABLE IF NOT EXISTS loan_applications (
        id CHAR(36) PRIMARY KEY,
        merchant_id CHAR(36) NOT NULL,
        requested_principal_centavos INT NOT NULL CHECK (requested_principal_centavos > 0),
        home_address VARCHAR(500) NOT NULL,
        birthdate DATE NOT NULL,
        id_type VARCHAR(100) NOT NULL,
        status VARCHAR(12) NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'offered', 'rejected', 'accepted', 'disbursed')),
        open_merchant_id VARCHAR(36) GENERATED ALWAYS AS (
          CASE WHEN status IN ('pending', 'offered', 'accepted') THEN RTRIM(merchant_id) ELSE NULL END
        ) STORED,
        offered_principal_centavos INT CHECK (offered_principal_centavos > 0),
        total_repayment_centavos INT,
        daily_deduction_basis_points SMALLINT CHECK (daily_deduction_basis_points BETWEEN 1 AND 10000),
        created_at DATETIME(3) NOT NULL,
        decided_at DATETIME(3),
        accepted_at DATETIME(3),
        CHECK (total_repayment_centavos >= offered_principal_centavos),
        UNIQUE KEY loan_applications_one_open (open_merchant_id),
        KEY loan_applications_merchant (merchant_id, id),
        FOREIGN KEY (merchant_id) REFERENCES merchant_signups(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

      CREATE TABLE IF NOT EXISTS loan_application_documents (
        application_id CHAR(36) NOT NULL,
        kind VARCHAR(16) NOT NULL CHECK (kind IN ('identity', 'businessPermit')),
        filename VARCHAR(255) NOT NULL,
        content MEDIUMBLOB NOT NULL CHECK (OCTET_LENGTH(content) BETWEEN 1 AND 2097152),
        PRIMARY KEY (application_id, kind),
        FOREIGN KEY (application_id) REFERENCES loan_applications(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

      CREATE TABLE IF NOT EXISTS loan_disbursements (
        application_id CHAR(36) PRIMARY KEY,
        method VARCHAR(16) NOT NULL CHECK (method IN ('bankTransfer', 'eWallet', 'cash')),
        reference VARCHAR(128) NOT NULL,
        recorded_at DATETIME(3) NOT NULL,
        FOREIGN KEY (application_id) REFERENCES loan_applications(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

      CREATE TABLE IF NOT EXISTS merchant_qr_sales (
        id CHAR(36) PRIMARY KEY,
        merchant_id CHAR(36) NOT NULL,
        reference VARCHAR(128) NOT NULL,
        amount_centavos INT NOT NULL CHECK (amount_centavos > 0),
        received_at DATETIME(3) NOT NULL,
        UNIQUE (merchant_id, reference),
        KEY merchant_qr_sales_history (merchant_id, received_at, id),
        FOREIGN KEY (merchant_id) REFERENCES merchant_signups(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

      CREATE TABLE IF NOT EXISTS loan_repayments (
        id CHAR(36) PRIMARY KEY,
        application_id CHAR(36) NOT NULL,
        reference VARCHAR(128) NOT NULL,
        amount_centavos INT NOT NULL CHECK (amount_centavos > 0),
        applied_at DATETIME(3) NOT NULL,
        UNIQUE (application_id, reference),
        KEY loan_repayments_history (application_id, applied_at, id),
        FOREIGN KEY (application_id) REFERENCES loan_disbursements(application_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

      CREATE OR REPLACE SQL SECURITY INVOKER VIEW loan_balances AS
      SELECT m.lender_id, a.merchant_id, a.id AS application_id,
        COALESCE(r.repaid_centavos, 0) AS repaid_centavos,
        GREATEST(a.total_repayment_centavos - COALESCE(r.repaid_centavos, 0), 0) AS outstanding_centavos
      FROM loan_disbursements d
      JOIN loan_applications a ON a.id = d.application_id
      JOIN merchant_signups m ON m.id = a.merchant_id
      LEFT JOIN (
        SELECT application_id, SUM(amount_centavos) AS repaid_centavos
        FROM loan_repayments GROUP BY application_id
      ) r ON r.application_id = a.id;
    `,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await runMigrationStatements(
      queryRunner,
      `
      DROP VIEW IF EXISTS loan_balances;
      DROP TABLE IF EXISTS loan_repayments;
      DROP TABLE IF EXISTS merchant_qr_sales;
      DROP TABLE IF EXISTS loan_disbursements;
      DROP TABLE IF EXISTS loan_application_documents;
      DROP TABLE IF EXISTS loan_applications;
      DROP TABLE IF EXISTS lender_loan_terms;
    `,
    );
  }
}
