import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtSigner, JwtVerifier } from '@nestjs/authentication';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { philippineMobileSchema } from '../onboarding/onboarding.schemas.js';

const mockCodeSchema = z
  .string()
  .length(6)
  .regex(/^\d{6}$/);
const tokenLifetimeSeconds = 15 * 60;

export const mockVerificationSchema = z.strictObject({
  mobile: philippineMobileSchema,
  code: mockCodeSchema,
});

export type MockVerificationRequest = z.infer<typeof mockVerificationSchema>;

function configureMockVerification() {
  const {
    NODE_ENV: environment,
    JUNO_MERCHANT_MOCK_CODE: code,
    JUNO_MERCHANT_MOCK_SECRET: secret,
    JUNO_MERCHANT_MOCK_MOBILES: mobiles,
    JUNO_MERCHANT_ISSUER: issuer,
    JUNO_MERCHANT_AUDIENCE: audience,
    JUNO_MERCHANT_JWKS_URL: jwks,
  } = process.env;
  if (code === undefined && secret === undefined && mobiles === undefined) {
    return undefined;
  }

  if (
    !environment ||
    !['development', 'test', 'staging'].includes(environment)
  ) {
    throw new Error(
      'Mock mobile verification is available only in development, test, or staging.',
    );
  }
  if (issuer !== undefined || audience !== undefined || jwks !== undefined) {
    throw new Error(
      'Choose either mock mobile verification or an identity provider.',
    );
  }

  const parsedCode = mockCodeSchema.safeParse(code);
  const parsedMobiles = z
    .array(philippineMobileSchema)
    .min(1)
    .safeParse(mobiles?.split(','));
  if (
    !parsedCode.success ||
    !secret ||
    Buffer.byteLength(secret) < 32 ||
    !parsedMobiles.success
  ) {
    throw new Error(
      'Set JUNO_MERCHANT_MOCK_CODE to six digits, JUNO_MERCHANT_MOCK_SECRET to a random secret of at least 32 bytes, and JUNO_MERCHANT_MOCK_MOBILES to a comma-separated list of Philippine test numbers.',
    );
  }

  const tokenOptions = {
    key: Buffer.from(secret),
    issuer: 'urn:juno:mock-merchant',
    audience: 'juno-merchant-mock',
    type: 'at+jwt',
  };
  return {
    code: Buffer.from(parsedCode.data),
    mobiles: new Set(parsedMobiles.data),
    signer: new JwtSigner({
      ...tokenOptions,
      ttl: tokenLifetimeSeconds * 1000,
    }),
    verifier: new JwtVerifier({ ...tokenOptions, required: ['exp', 'sub'] }),
  };
}

@Injectable()
export class MockMobileVerificationService {
  private readonly config = configureMockVerification();

  get verifier() {
    return this.config?.verifier;
  }

  verify({ mobile, code }: MockVerificationRequest) {
    const config = this.config;
    if (!config) {
      throw new NotFoundException();
    }
    const candidate = Buffer.from(code);
    if (
      candidate.length !== config.code.length ||
      !timingSafeEqual(candidate, config.code) ||
      !config.mobiles.has(mobile)
    ) {
      throw new UnauthorizedException('Invalid mock verification credentials.');
    }

    return {
      accessToken: config.signer.sign({
        sub: `mock:${mobile}`,
        phone_number: mobile,
        phone_number_verified: true,
      }),
      expiresIn: tokenLifetimeSeconds,
    };
  }
}
