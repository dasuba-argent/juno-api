import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MerchantSignup } from '../onboarding/onboarding.entities.js';
import { MerchantAuthController } from './merchant-auth.controller.js';
import { MerchantAuthProvider } from './merchant-auth.provider.js';
import { MerchantAuthService } from './merchant-auth.service.js';
import { MerchantIdentity } from './merchant-identity.entity.js';
import { MerchantTokenVerifier } from './merchant-token-verifier.js';
import { MockMobileVerificationService } from './mock-mobile-verification.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([MerchantSignup, MerchantIdentity])],
  controllers: [MerchantAuthController],
  providers: [
    MerchantAuthProvider,
    MerchantAuthService,
    MerchantTokenVerifier,
    MockMobileVerificationService,
  ],
})
export class MerchantAuthModule {}
