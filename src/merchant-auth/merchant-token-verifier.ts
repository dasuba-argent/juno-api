import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import {
  AuthenticationError,
  JwtError,
  JwtVerifier,
} from '@nestjs/authentication';
import { MockMobileVerificationService } from './mock-mobile-verification.service.js';

export interface VerifiedMerchantIdentity {
  issuer: string;
  subject: string;
  mobile: string;
}

export const merchantChallenge = 'Bearer realm="juno-merchant"';

function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.hash &&
      value === value.trim()
    );
  } catch {
    return false;
  }
}

function configureVerifier(): JwtVerifier | undefined {
  const {
    JUNO_MERCHANT_ISSUER: issuer,
    JUNO_MERCHANT_AUDIENCE: audience,
    JUNO_MERCHANT_JWKS_URL: jwks,
  } = process.env;
  if (issuer === undefined && audience === undefined && jwks === undefined) {
    return undefined;
  }
  if (
    !issuer ||
    issuer.length > 255 ||
    !isHttpsUrl(issuer) ||
    !audience?.trim() ||
    !jwks ||
    !isHttpsUrl(jwks)
  ) {
    throw new Error(
      'Merchant login requires JUNO_MERCHANT_ISSUER, JUNO_MERCHANT_AUDIENCE and JUNO_MERCHANT_JWKS_URL. Use HTTPS issuer and JWKS URLs.',
    );
  }
  return new JwtVerifier({
    issuer,
    audience,
    jwks,
    type: 'at+jwt',
    required: ['exp', 'sub'],
  });
}

@Injectable()
export class MerchantTokenVerifier {
  private readonly verifier: JwtVerifier | undefined;

  constructor(mock: MockMobileVerificationService) {
    this.verifier = mock.verifier ?? configureVerifier();
  }

  async authenticate(
    authorization: string | undefined,
  ): Promise<VerifiedMerchantIdentity | null> {
    const token =
      /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(
        authorization ?? '',
      )?.[1];
    if (!token) {
      return null;
    }
    if (!this.verifier) {
      throw new ServiceUnavailableException('Merchant sign-in is unavailable.');
    }

    let claims;
    try {
      claims = await this.verifier.verify(token);
    } catch (error) {
      if (error instanceof JwtError) {
        throw this.invalidToken();
      }
      throw new ServiceUnavailableException('Merchant sign-in is unavailable.');
    }

    if (
      typeof claims.iss !== 'string' ||
      typeof claims.sub !== 'string' ||
      claims.sub.length === 0 ||
      claims.sub.length > 255 ||
      claims.phone_number_verified !== true ||
      typeof claims.phone_number !== 'string' ||
      !/^\+639\d{9}$/.test(claims.phone_number)
    ) {
      throw this.invalidToken();
    }
    return {
      issuer: claims.iss,
      subject: claims.sub,
      mobile: claims.phone_number,
    };
  }

  private invalidToken() {
    return new AuthenticationError('Invalid merchant access token.', {
      challenge: `${merchantChallenge}, error="invalid_token"`,
    });
  }
}
