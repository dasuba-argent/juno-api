import { z } from 'zod';

const principal = z.int().positive().max(2_147_483_647);
const deduction = z.int().min(1).max(10_000);
const statuses = [
  'pending',
  'offered',
  'rejected',
  'accepted',
  'disbursed',
] as const;

export const termsSchema = z.strictObject({
  maximumPrincipalCentavos: principal,
  dailyDeductionBasisPoints: deduction,
});

export const applicationSchema = z.strictObject({
  requestedPrincipalCentavos: z
    .string()
    .regex(/^[1-9]\d{0,9}$/)
    .transform(Number)
    .pipe(principal),
  homeAddress: z.string().trim().min(1).max(500),
  birthdate: z.iso.date(),
  idType: z.string().trim().min(1).max(100),
});

export const applicationsQuerySchema = z.strictObject({
  status: z.enum(statuses).optional(),
  after: z.uuid().optional(),
  limit: z
    .string()
    .regex(/^(?:[1-9]\d?|100)$/)
    .transform(Number)
    .optional(),
});

export const documentKindSchema = z.enum(['identity', 'businessPermit']);
export const loanIdSchema = z.uuid();

export const offerSchema = z
  .strictObject({
    principalCentavos: principal,
    totalRepaymentCentavos: principal,
  })
  .refine((offer) => offer.totalRepaymentCentavos >= offer.principalCentavos, {
    path: ['totalRepaymentCentavos'],
    message: 'Total repayment must cover principal.',
  });

export const disbursementSchema = z.strictObject({
  method: z.enum(['bankTransfer', 'eWallet', 'cash']),
  reference: z.string().trim().min(1).max(128),
});

export type Application = z.infer<typeof applicationSchema>;
export type ApplicationsQuery = z.infer<typeof applicationsQuerySchema>;
export type DocumentKind = z.infer<typeof documentKindSchema>;
export type LoanTerms = z.infer<typeof termsSchema>;
export type LoanOffer = z.infer<typeof offerSchema>;
export type Disbursement = z.infer<typeof disbursementSchema>;
export type ApplicationStatus = (typeof statuses)[number];
