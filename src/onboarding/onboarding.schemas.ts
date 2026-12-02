import { z } from 'zod';

export const philippineMobileSchema = z
  .string()
  .trim()
  .max(32)
  .transform((value) => value.replace(/[ ()-]/g, ''))
  .pipe(
    z.string().regex(/^(?:0|\+?63)9\d{9}$/, 'Use a Philippine mobile number.'),
  )
  .transform((value) => `+63${value.slice(-10)}`);

export const createInviteSchema = z.strictObject({
  mobile: philippineMobileSchema,
});
export const merchantSignupSchema = z.strictObject({
  inviteToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  fullName: z.string().trim().min(1).max(160),
  storeName: z.string().trim().min(1).max(160),
  storeAddress: z.string().trim().min(1).max(500),
  mobile: philippineMobileSchema,
});

export const merchantIdSchema = z.uuid();
export const listMerchantsSchema = z.strictObject({
  status: z.enum(['pending', 'approved']).optional(),
  after: z.uuid().optional(),
  limit: z
    .string()
    .regex(/^(?:[1-9]\d?|100)$/)
    .transform(Number)
    .optional(),
});

export type CreateInvite = z.infer<typeof createInviteSchema>;
export type MerchantSignupRequest = z.infer<typeof merchantSignupSchema>;
export type ListMerchants = z.infer<typeof listMerchantsSchema>;
