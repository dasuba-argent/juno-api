import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Lending1796176800000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE lender_loan_terms (
        lender_id uuid PRIMARY KEY REFERENCES lenders(id),
        maximum_principal_centavos integer NOT NULL CHECK (maximum_principal_centavos > 0),
        daily_deduction_basis_points smallint NOT NULL CHECK (daily_deduction_basis_points BETWEEN 1 AND 10000)
      );

      CREATE TABLE loan_applications (
        id uuid PRIMARY KEY,
        merchant_id uuid NOT NULL REFERENCES merchant_signups(id),
        requested_principal_centavos integer NOT NULL CHECK (requested_principal_centavos > 0),
        home_address varchar(500) NOT NULL,
        birthdate date NOT NULL,
        id_type varchar(100) NOT NULL,
        status varchar(12) NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'offered', 'rejected', 'accepted', 'disbursed')),
        offered_principal_centavos integer CHECK (offered_principal_centavos > 0),
        total_repayment_centavos integer CHECK (total_repayment_centavos >= offered_principal_centavos),
        daily_deduction_basis_points smallint CHECK (daily_deduction_basis_points BETWEEN 1 AND 10000),
        created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        decided_at timestamptz,
        accepted_at timestamptz
      );

      CREATE INDEX loan_applications_merchant ON loan_applications (merchant_id, id);
      CREATE UNIQUE INDEX loan_applications_one_open
        ON loan_applications (merchant_id) WHERE status IN ('pending', 'offered', 'accepted');

      CREATE TABLE loan_application_documents (
        application_id uuid NOT NULL REFERENCES loan_applications(id),
        kind varchar(16) NOT NULL CHECK (kind IN ('identity', 'businessPermit')),
        filename varchar(255) NOT NULL,
        content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 2097152),
        PRIMARY KEY (application_id, kind)
      );

      CREATE TABLE loan_disbursements (
        application_id uuid PRIMARY KEY REFERENCES loan_applications(id),
        method varchar(16) NOT NULL CHECK (method IN ('bankTransfer', 'eWallet', 'cash')),
        reference varchar(128) NOT NULL,
        recorded_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE merchant_qr_sales (
        id uuid PRIMARY KEY,
        merchant_id uuid NOT NULL REFERENCES merchant_signups(id),
        reference varchar(128) NOT NULL,
        amount_centavos integer NOT NULL CHECK (amount_centavos > 0),
        received_at timestamptz NOT NULL,
        UNIQUE (merchant_id, reference)
      );
      CREATE INDEX merchant_qr_sales_history ON merchant_qr_sales (merchant_id, received_at DESC, id DESC);

      CREATE TABLE loan_repayments (
        id uuid PRIMARY KEY,
        application_id uuid NOT NULL REFERENCES loan_disbursements(application_id),
        reference varchar(128) NOT NULL,
        amount_centavos integer NOT NULL CHECK (amount_centavos > 0),
        applied_at timestamptz NOT NULL,
        UNIQUE (application_id, reference)
      );
      CREATE INDEX loan_repayments_history ON loan_repayments (application_id, applied_at DESC, id DESC);

      CREATE VIEW loan_balances AS
      SELECT m.lender_id, a.merchant_id, a.id AS application_id,
        COALESCE(r.repaid_centavos, 0) AS repaid_centavos,
        GREATEST(a.total_repayment_centavos - COALESCE(r.repaid_centavos, 0), 0) AS outstanding_centavos
      FROM loan_disbursements d
      JOIN loan_applications a ON a.id = d.application_id
      JOIN merchant_signups m ON m.id = a.merchant_id
      LEFT JOIN LATERAL (
        SELECT SUM(amount_centavos) AS repaid_centavos
        FROM loan_repayments WHERE application_id = a.id
      ) r ON true;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP VIEW loan_balances;
      DROP TABLE loan_repayments;
      DROP TABLE merchant_qr_sales;
      DROP TABLE loan_disbursements;
      DROP TABLE loan_application_documents;
      DROP TABLE loan_applications;
      DROP TABLE lender_loan_terms;
    `);
  }
}
