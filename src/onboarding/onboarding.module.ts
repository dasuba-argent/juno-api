import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LenderKeyProvider } from './lender-key.provider.js';
import {
  LenderOnboardingController,
  MerchantSignupController,
} from './onboarding.controller.js';
import { onboardingEntities } from './onboarding.entities.js';
import { OnboardingService } from './onboarding.service.js';

@Module({
  imports: [TypeOrmModule.forFeature(onboardingEntities)],
  controllers: [LenderOnboardingController, MerchantSignupController],
  providers: [LenderKeyProvider, OnboardingService],
})
export class OnboardingModule {}
