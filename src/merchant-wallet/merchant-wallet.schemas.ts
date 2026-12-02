import { z } from 'zod';

const cursor = z
  .string()
  .regex(/^[1-9][0-9]{0,19}$/)
  .pipe(
    z.string().refine((value) => BigInt(value) <= 18_446_744_073_709_551_615n),
  );

export const walletHistoryQuery = z.strictObject({
  limit: z
    .string()
    .regex(/^(?:[1-9]\d?|100)$/)
    .transform(Number)
    .optional(),
  beforeId: cursor.optional(),
});

export type WalletHistoryQuery = z.infer<typeof walletHistoryQuery>;

export const walletBalanceResponse = z.object({
  ok: z.literal(true),
  availableCentavos: z.int().nonnegative(),
});

export const walletHistoryResponse = z.object({
  ok: z.literal(true),
  transactions: z.array(
    z.object({
      id: cursor,
      reference: z.string().min(1),
      direction: z.enum(['credit', 'debit']),
      amountCentavos: z.int().positive(),
      availableCentavos: z.int().nonnegative(),
      createdAt: z.iso.datetime(),
    }),
  ),
  nextBeforeId: cursor.nullable(),
});
