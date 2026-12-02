import {
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Post,
} from '@nestjs/common';
import {
  Authenticate,
  AuthenticationError,
  CurrentUser,
  Public,
} from '@nestjs/authentication';
import { MerchantAuthService } from './merchant-auth.service.js';
import { MerchantAuthProvider } from './merchant-auth.provider.js';
import type { MerchantProfile } from './merchant-auth.provider.js';
import {
  merchantChallenge,
  MerchantTokenVerifier,
} from './merchant-token-verifier.js';

@Controller('merchant')
export class MerchantAuthController {
  constructor(
    private readonly tokens: MerchantTokenVerifier,
    private readonly merchants: MerchantAuthService,
  ) {}

  @Post('login')
  @Public()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async login(@Headers('authorization') authorization: string | undefined) {
    const identity = await this.tokens.authenticate(authorization);
    if (!identity) {
      throw new AuthenticationError('A merchant access token is required.', {
        challenge: merchantChallenge,
      });
    }
    return this.merchants.login(identity);
  }

  @Get('me')
  @Authenticate({ providers: [MerchantAuthProvider] })
  @Header('Cache-Control', 'no-store')
  me(@CurrentUser() merchant: MerchantProfile) {
    return merchant;
  }
}
