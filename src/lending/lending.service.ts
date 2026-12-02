import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { EntityManager } from 'typeorm';
import type { MerchantProfile } from '../merchant-auth/merchant-auth.provider.js';
import type { ApplicationFiles } from './loan-documents.js';
import { loanDocuments } from './loan-documents.js';
import type {
  Application,
  ApplicationStatus,
  ApplicationsQuery,
  Disbursement,
  DocumentKind,
  LoanOffer,
  LoanTerms,
} from './lending.schemas.js';

interface ApplicationRow {
  id: string;
  merchant_id: string;
  store_name: string;
  status: ApplicationStatus;
  requested_principal_centavos: number;
  offered_principal_centavos: number | null;
  total_repayment_centavos: number | null;
  daily_deduction_basis_points: number | null;
  home_address: string;
  birthdate_text: string;
  id_type: string;
  created_at: Date;
  decided_at: Date | null;
  accepted_at: Date | null;
}
type ApplicationOwner = { lenderId: string } | { merchantId: string };
export interface RecordedDisbursement extends Disbursement {
  recordedAt: Date;
}
const requiredSalesDays = 7;

function applicationSummary(row: ApplicationRow) {
  return {
    id: row.id,
    merchantId: row.merchant_id,
    storeName: row.store_name,
    status: row.status,
    requestedPrincipalCentavos: row.requested_principal_centavos,
    offer:
      row.offered_principal_centavos === null
        ? null
        : {
            principalCentavos: row.offered_principal_centavos,
            totalRepaymentCentavos: row.total_repayment_centavos,
            dailyDeductionBasisPoints: row.daily_deduction_basis_points,
          },
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    acceptedAt: row.accepted_at,
  };
}

async function findApplication(
  manager: EntityManager,
  id: string,
  owner: ApplicationOwner,
  lock = false,
) {
  const lenderId = 'lenderId' in owner ? owner.lenderId : null;
  const merchantId = 'merchantId' in owner ? owner.merchantId : null;
  const [application] = await manager.sql<ApplicationRow[]>`
    SELECT a.*, DATE_FORMAT(a.birthdate, '%Y-%m-%d') AS birthdate_text,
      (SELECT m.store_name FROM merchant_signups m WHERE m.id = a.merchant_id) AS store_name
    FROM loan_applications a
    WHERE a.id = ${id} AND EXISTS (
      SELECT 1 FROM merchant_signups m WHERE m.id = a.merchant_id
        AND (m.lender_id = ${lenderId} OR m.id = ${merchantId})
    )
    ${() => (lock ? 'FOR UPDATE' : '')}
  `;
  if (!application) {
    throw new NotFoundException('Loan application was not found.');
  }
  return application;
}

async function getTerms(
  manager: EntityManager,
  lenderId: string,
  lock = false,
) {
  const [terms] = await manager.sql<LoanTerms[]>`
    SELECT maximum_principal_centavos AS "maximumPrincipalCentavos",
      daily_deduction_basis_points AS "dailyDeductionBasisPoints"
    FROM lender_loan_terms WHERE lender_id = ${lenderId}
    ${() => (lock ? 'LOCK IN SHARE MODE' : '')}
  `;
  return terms ?? null;
}

async function countSalesDays(manager: EntityManager, merchantId: string) {
  const [sales] = await manager.sql<{ days: number }[]>`
    SELECT COUNT(DISTINCT DATE(DATE_ADD(received_at, INTERVAL 8 HOUR))) AS days
    FROM merchant_qr_sales
    WHERE merchant_id = ${merchantId} AND received_at <= UTC_TIMESTAMP(3)
  `;
  return sales.days;
}

async function findDisbursement(manager: EntityManager, applicationId: string) {
  const [disbursement] = await manager.sql<RecordedDisbursement[]>`
    SELECT method, reference, recorded_at AS "recordedAt"
    FROM loan_disbursements WHERE application_id = ${applicationId}
  `;
  return disbursement;
}

@Injectable()
export class LendingService {
  constructor(private readonly database: DataSource) {}

  terms(lenderId: string) {
    return getTerms(this.database.manager, lenderId);
  }

  async updateTerms(lenderId: string, terms: LoanTerms) {
    await this.database.sql`
      INSERT INTO lender_loan_terms VALUES (
        ${lenderId}, ${terms.maximumPrincipalCentavos}, ${terms.dailyDeductionBasisPoints}
      )
      ON DUPLICATE KEY UPDATE
        maximum_principal_centavos = ${terms.maximumPrincipalCentavos},
        daily_deduction_basis_points = ${terms.dailyDeductionBasisPoints}
    `;
    return terms;
  }

  async applications(owner: ApplicationOwner, query: ApplicationsQuery) {
    const lenderId = 'lenderId' in owner ? owner.lenderId : null;
    const merchantId = 'merchantId' in owner ? owner.merchantId : null;
    const status = query.status ?? null;
    const after = query.after ?? null;
    const limit = query.limit ?? 25;
    const rows = await this.database.sql<ApplicationRow[]>`
      SELECT a.id, a.merchant_id, m.store_name, a.status, a.requested_principal_centavos,
        a.offered_principal_centavos, a.total_repayment_centavos, a.daily_deduction_basis_points,
        a.created_at, a.decided_at, a.accepted_at
      FROM loan_applications a JOIN merchant_signups m ON m.id = a.merchant_id
      WHERE (m.lender_id = ${lenderId} OR m.id = ${merchantId})
        AND (${status} IS NULL OR a.status = ${status})
        AND (${after} IS NULL OR a.id > ${after})
      ORDER BY a.id LIMIT ${limit + 1}
    `;
    const page = rows.slice(0, limit);
    return {
      applications: page.map(applicationSummary),
      nextAfter: rows.length > limit ? page.at(-1)?.id : null,
    };
  }

  async detail(lenderId: string, id: string) {
    const owner = { lenderId };
    const row = await findApplication(this.database.manager, id, owner);
    const [details] = await this.database.sql<
      {
        fullName: string;
        storeAddress: string;
        mobile: string;
      }[]
    >`
      SELECT m.full_name AS "fullName", m.store_address AS "storeAddress", m.mobile
      FROM merchant_signups m WHERE m.id = ${row.merchant_id}
    `;
    const documents = await this.database.sql<
      { kind: DocumentKind; filename: string }[]
    >`
      SELECT kind, filename FROM loan_application_documents WHERE application_id = ${id} ORDER BY kind
    `;
    const disbursement = await findDisbursement(this.database.manager, id);
    return {
      ...applicationSummary(row),
      qualifyingSalesDays: await countSalesDays(
        this.database.manager,
        row.merchant_id,
      ),
      requiredSalesDays,
      kyc: {
        fullName: details.fullName,
        storeName: row.store_name,
        storeAddress: details.storeAddress,
        mobile: details.mobile,
        homeAddress: row.home_address,
        birthdate: row.birthdate_text,
        idType: row.id_type,
        documents,
      },
      disbursement: disbursement ?? null,
    };
  }

  async document(lenderId: string, id: string, kind: DocumentKind) {
    const [doc] = await this.database.sql<
      { filename: string; content: Buffer }[]
    >`
      SELECT d.filename, d.content FROM loan_application_documents d
      JOIN loan_applications a ON a.id = d.application_id
      JOIN merchant_signups m ON m.id = a.merchant_id
      WHERE a.id = ${id} AND m.lender_id = ${lenderId} AND d.kind = ${kind}
    `;
    if (!doc) {
      throw new NotFoundException('Loan document was not found.');
    }
    return doc;
  }

  async submit(
    merchant: MerchantProfile,
    input: Application,
    files: ApplicationFiles | undefined,
  ) {
    if (merchant.status !== 'approved') {
      throw new ForbiddenException(
        'Merchant signup must be approved before applying.',
      );
    }
    const documents = loanDocuments(files);
    const id = randomUUID();
    const owner = { merchantId: merchant.id };
    return this.database.transaction('READ COMMITTED', async (manager) => {
      const [profile] = await manager.sql<
        { lender_id: string; today: string }[]
      >`
        SELECT lender_id, DATE_FORMAT(DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 8 HOUR), '%Y-%m-%d') AS today
        FROM merchant_signups WHERE id = ${merchant.id} FOR UPDATE
      `;
      if (input.birthdate >= profile.today) {
        throw new BadRequestException('Birthdate must precede today.');
      }
      const terms = await getTerms(manager, profile.lender_id, true);
      if (!terms) {
        throw new ConflictException(
          'The lender has not configured loan terms.',
        );
      }
      if (input.requestedPrincipalCentavos > terms.maximumPrincipalCentavos) {
        throw new BadRequestException(
          'The amount exceeds the lender’s maximum principal.',
        );
      }
      const [existing] = await manager.sql<{ has_loan: number }[]>`
        SELECT EXISTS (
          SELECT 1 FROM loan_applications WHERE merchant_id = ${merchant.id}
          AND status IN ('pending', 'offered', 'accepted')
        ) OR EXISTS (
          SELECT 1 FROM loan_balances WHERE merchant_id = ${merchant.id} AND outstanding_centavos > 0
        ) AS has_loan
      `;
      if (existing.has_loan) {
        throw new ConflictException(
          'The merchant already has an open application or active loan.',
        );
      }

      await manager.sql`
        INSERT INTO loan_applications (id, merchant_id, requested_principal_centavos, home_address, birthdate, id_type, created_at)
        VALUES (${id}, ${merchant.id}, ${input.requestedPrincipalCentavos},
          ${input.homeAddress}, ${input.birthdate}, ${input.idType}, UTC_TIMESTAMP(3))
      `;
      for (const document of documents) {
        await manager.sql`
          INSERT INTO loan_application_documents VALUES (${id}, ${document.kind}, ${document.filename}, ${document.content})
        `;
      }
      return applicationSummary(await findApplication(manager, id, owner));
    });
  }

  async offer(lenderId: string, id: string, offer: LoanOffer) {
    const owner = { lenderId };
    return this.database.transaction('READ COMMITTED', async (manager) => {
      const application = await findApplication(manager, id, owner, true);
      if (application.status !== 'pending') {
        if (
          application.offered_principal_centavos === offer.principalCentavos &&
          application.total_repayment_centavos === offer.totalRepaymentCentavos
        ) {
          return applicationSummary(application);
        }
        throw new ConflictException(
          'Only a pending application can receive an offer.',
        );
      }
      const terms = await getTerms(manager, lenderId, true);
      if (!terms) {
        throw new ConflictException(
          'Configure lender loan terms before making an offer.',
        );
      }
      if (
        offer.principalCentavos > terms.maximumPrincipalCentavos ||
        offer.principalCentavos > application.requested_principal_centavos
      ) {
        throw new BadRequestException(
          'The offer exceeds the requested amount or lender limit.',
        );
      }

      if (
        (await countSalesDays(manager, application.merchant_id)) <
        requiredSalesDays
      ) {
        throw new ConflictException(
          'An offer requires QR sales on at least seven Philippine business dates.',
        );
      }
      await manager.sql`
        UPDATE loan_applications
        SET status = 'offered', offered_principal_centavos = ${offer.principalCentavos},
          total_repayment_centavos = ${offer.totalRepaymentCentavos},
          daily_deduction_basis_points = ${terms.dailyDeductionBasisPoints}, decided_at = UTC_TIMESTAMP(3)
        WHERE id = ${id}
      `;
      return applicationSummary(await findApplication(manager, id, owner));
    });
  }

  reject(lenderId: string, id: string) {
    const owner = { lenderId };
    return this.database.transaction('READ COMMITTED', async (manager) => {
      const application = await findApplication(manager, id, owner, true);
      if (application.status === 'rejected') {
        return applicationSummary(application);
      }
      if (application.status !== 'pending') {
        throw new ConflictException(
          'Only a pending application can be rejected.',
        );
      }
      await manager.sql`UPDATE loan_applications SET status = 'rejected', decided_at = UTC_TIMESTAMP(3) WHERE id = ${id}`;
      return applicationSummary(await findApplication(manager, id, owner));
    });
  }

  accept(merchantId: string, id: string) {
    const owner = { merchantId };
    return this.database.transaction('READ COMMITTED', async (manager) => {
      const application = await findApplication(manager, id, owner, true);
      if (
        application.status === 'accepted' ||
        application.status === 'disbursed'
      ) {
        return applicationSummary(application);
      }
      if (application.status !== 'offered') {
        throw new ConflictException('Only an offered loan can be accepted.');
      }
      await manager.sql`UPDATE loan_applications SET status = 'accepted', accepted_at = UTC_TIMESTAMP(3) WHERE id = ${id}`;
      return applicationSummary(await findApplication(manager, id, owner));
    });
  }

  disburse(lenderId: string, id: string, input: Disbursement) {
    const owner = { lenderId };
    return this.database.transaction('READ COMMITTED', async (manager) => {
      const candidate = await findApplication(manager, id, owner);
      await manager.sql`SELECT id FROM merchant_signups WHERE id = ${candidate.merchant_id} FOR UPDATE`;
      const application = await findApplication(manager, id, owner, true);
      if (application.status === 'disbursed') {
        const existing = await findDisbursement(manager, id);
        if (
          existing.method !== input.method ||
          existing.reference !== input.reference
        ) {
          throw new ConflictException(
            'Disbursement has already been recorded.',
          );
        }
        return { ...applicationSummary(application), disbursement: existing };
      }
      if (application.status !== 'accepted') {
        throw new ConflictException(
          'The merchant must accept the offer before disbursement.',
        );
      }
      await manager.sql`
        INSERT INTO loan_disbursements (application_id, method, reference, recorded_at)
        VALUES (${id}, ${input.method}, ${input.reference}, UTC_TIMESTAMP(3))
      `;
      const disbursement = await findDisbursement(manager, id);
      await manager.sql`UPDATE loan_applications SET status = 'disbursed' WHERE id = ${id}`;
      return {
        ...applicationSummary(await findApplication(manager, id, owner)),
        disbursement,
      };
    });
  }
}
