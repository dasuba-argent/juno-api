import { Injectable } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import {
  AuthenticationError,
  AuthenticationProvider,
  AuthenticationRegistry,
} from '@nestjs/authentication';
import { MerchantAuthService } from './merchant-auth.service.js';
import {
  merchantChallenge,
  MerchantTokenVerifier,
} from './merchant-token-verifier.js';

export type MerchantProfile = NonNullable<
  Awaited<ReturnType<MerchantAuthService['current']>>
>;

@Injectable()
export class MerchantAuthProvider extends AuthenticationProvider<MerchantProfile> {
  constructor(
    private readonly tokens: MerchantTokenVerifier,
    private readonly merchants: MerchantAuthService,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this, { order: 1 });
  }

  async authenticate(context: ExecutionContext) {
    const identity = await this.tokens.authenticate(
      this.header(context, 'authorization'),
    );
    if (!identity) {
      return null;
    }
    const profile = await this.merchants.current(identity);
    if (!profile) {
      throw new AuthenticationError('Merchant sign-in is required.', {
        challenge: merchantChallenge,
      });
    }
    return { user: profile };
  }

  challenge() {
    return merchantChallenge;
  }
}
