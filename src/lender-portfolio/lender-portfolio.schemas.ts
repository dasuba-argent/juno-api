import { z } from 'zod';

const limit = z
  .string()
  .regex(/^(?:[1-9]\d?|100)$/)
  .transform(Number)
  .optional();

export const networkPortfolioQuerySchema = z.strictObject({
  limit,
  after: z.uuid().optional(),
});

export const merchantActivityQuerySchema = z.strictObject({
  limit,
  salesAfter: z.uuid().optional(),
  repaymentsAfter: z.uuid().optional(),
});

export type NetworkPortfolioQuery = z.infer<typeof networkPortfolioQuerySchema>;
export type MerchantActivityQuery = z.infer<typeof merchantActivityQuerySchema>;
