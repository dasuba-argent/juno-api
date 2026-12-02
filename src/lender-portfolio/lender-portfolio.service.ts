import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type {
  MerchantActivityQuery,
  NetworkPortfolioQuery,
} from './lender-portfolio.schemas.js';

interface PortfolioAmounts {
  qrSalesCentavos: string;
  repaymentsCentavos: string;
  outstandingCentavos: string;
}

export interface LenderOverview extends PortfolioAmounts {
  lenderId: string;
  lenderName: string;
  merchants: number;
  pendingSignups: number;
  pendingLoans: number;
  activeLoans: number;
  maximumPrincipalCentavos: number | null;
  dailyDeductionBasisPoints: number | null;
}

export interface PortfolioMerchant extends PortfolioAmounts {
  id: string;
  storeName: string;
}

export interface SaleActivity {
  id: string;
  reference: string;
  amountCentavos: number;
  businessDate: string;
  receivedAt: Date;
}

export interface RepaymentActivity {
  id: string;
  applicationId: string;
  reference: string;
  amountCentavos: number;
  businessDate: string;
  appliedAt: Date;
}

@Injectable()
export class LenderPortfolioService {
  constructor(private readonly database: DataSource) {}

  async overview(lenderId: string) {
    const [overview] = await this.database.sql<LenderOverview[]>`
      SELECT l.id AS "lenderId", l.name AS "lenderName",
        (SELECT COUNT(*) FROM merchant_signups WHERE lender_id = l.id) AS merchants,
        (SELECT COUNT(*) FROM merchant_signups WHERE lender_id = l.id AND approved_at IS NULL) AS "pendingSignups",
        (SELECT COUNT(*) FROM loan_applications a JOIN merchant_signups m ON m.id = a.merchant_id
          WHERE m.lender_id = l.id AND a.status = 'pending') AS "pendingLoans",
        COALESCE(loans.active, 0) AS "activeLoans",
        CAST(COALESCE((
          SELECT SUM(s.amount_centavos) FROM merchant_qr_sales s JOIN merchant_signups m ON m.id = s.merchant_id
          WHERE m.lender_id = l.id AND s.received_at <= UTC_TIMESTAMP(3)
        ), 0) AS CHAR) AS "qrSalesCentavos",
        CAST(COALESCE(loans.repaid, 0) AS CHAR) AS "repaymentsCentavos",
        CAST(COALESCE(loans.outstanding, 0) AS CHAR) AS "outstandingCentavos",
        terms.maximum_principal_centavos AS "maximumPrincipalCentavos",
        terms.daily_deduction_basis_points AS "dailyDeductionBasisPoints"
      FROM lenders l
      LEFT JOIN lender_loan_terms terms ON terms.lender_id = l.id
      LEFT JOIN (
        SELECT lender_id, COUNT(CASE WHEN outstanding_centavos > 0 THEN 1 END) AS active,
          SUM(repaid_centavos) AS repaid, SUM(outstanding_centavos) AS outstanding
        FROM loan_balances WHERE lender_id = ${lenderId} GROUP BY lender_id
      ) loans ON loans.lender_id = l.id
      WHERE l.id = ${lenderId}
    `;
    if (!overview) {
      throw new NotFoundException('Lender portfolio was not found.');
    }
    return overview;
  }

  async network(lenderId: string, query: NetworkPortfolioQuery) {
    const after = query.after ?? null;
    const limit = query.limit ?? 25;
    const rows = await this.database.sql<PortfolioMerchant[]>`
      SELECT m.id, m.store_name AS "storeName",
        CAST(COALESCE((
          SELECT SUM(amount_centavos) FROM merchant_qr_sales
          WHERE merchant_id = m.id AND received_at <= UTC_TIMESTAMP(3)
        ), 0) AS CHAR) AS "qrSalesCentavos",
        CAST(COALESCE((
          SELECT SUM(repaid_centavos) FROM loan_balances WHERE merchant_id = m.id
        ), 0) AS CHAR) AS "repaymentsCentavos",
        CAST(COALESCE((
          SELECT SUM(outstanding_centavos) FROM loan_balances WHERE merchant_id = m.id
        ), 0) AS CHAR) AS "outstandingCentavos"
      FROM merchant_signups m
      WHERE m.lender_id = ${lenderId} AND (${after} IS NULL OR m.id > ${after})
      ORDER BY m.id LIMIT ${limit + 1}
    `;
    const merchants = rows.slice(0, limit);
    return {
      merchants,
      nextAfter: rows.length > limit ? merchants.at(-1)?.id : null,
    };
  }

  async activity(
    lenderId: string,
    merchantId: string,
    query: MerchantActivityQuery,
  ) {
    const [merchant] = await this.database.sql<
      { id: string; storeName: string }[]
    >`
      SELECT id, store_name AS "storeName" FROM merchant_signups
      WHERE id = ${merchantId} AND lender_id = ${lenderId}
    `;
    if (!merchant) {
      throw new NotFoundException('Merchant signup was not found.');
    }

    const limit = query.limit ?? 25;
    const salesAfter = query.salesAfter ?? null;
    const repaymentsAfter = query.repaymentsAfter ?? null;
    const [saleRows, repaymentRows] = await Promise.all([
      this.database.sql<SaleActivity[]>`
        SELECT s.id, s.reference, s.amount_centavos AS "amountCentavos",
          DATE_FORMAT(DATE_ADD(s.received_at, INTERVAL 8 HOUR), '%Y-%m-%d') AS "businessDate",
          s.received_at AS "receivedAt"
        FROM merchant_qr_sales s
        WHERE s.merchant_id = ${merchantId} AND s.received_at <= UTC_TIMESTAMP(3)
          AND (${salesAfter} IS NULL OR (s.received_at, s.id) < (
            SELECT received_at, id FROM merchant_qr_sales WHERE id = ${salesAfter} AND merchant_id = ${merchantId}
          ))
        ORDER BY s.received_at DESC, s.id DESC LIMIT ${limit + 1}
      `,
      this.database.sql<RepaymentActivity[]>`
        SELECT r.id, r.application_id AS "applicationId", r.reference, r.amount_centavos AS "amountCentavos",
          DATE_FORMAT(DATE_ADD(r.applied_at, INTERVAL 8 HOUR), '%Y-%m-%d') AS "businessDate", r.applied_at AS "appliedAt"
        FROM loan_repayments r JOIN loan_applications a ON a.id = r.application_id
        WHERE a.merchant_id = ${merchantId}
          AND (${repaymentsAfter} IS NULL OR (r.applied_at, r.id) < (
            SELECT p.applied_at, p.id FROM loan_repayments p
            JOIN loan_applications pa ON pa.id = p.application_id
            WHERE p.id = ${repaymentsAfter} AND pa.merchant_id = ${merchantId}
          ))
        ORDER BY r.applied_at DESC, r.id DESC LIMIT ${limit + 1}
      `,
    ]);
    const sales = saleRows.slice(0, limit);
    const repayments = repaymentRows.slice(0, limit);
    return {
      merchant,
      sales,
      repayments,
      nextSalesAfter: saleRows.length > limit ? sales.at(-1)?.id : null,
      nextRepaymentsAfter:
        repaymentRows.length > limit ? repayments.at(-1)?.id : null,
    };
  }
}
