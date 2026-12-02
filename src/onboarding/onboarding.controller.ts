import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { Authenticate, CurrentUser, Public } from '@nestjs/authentication';
import { LenderKeyProvider } from './lender-key.provider.js';
import type { LenderPrincipal } from './lender-key.provider.js';
import {
  createInviteSchema,
  listMerchantsSchema,
  merchantIdSchema,
  merchantSignupSchema,
} from './onboarding.schemas.js';
import type {
  CreateInvite,
  ListMerchants,
  MerchantSignupRequest,
} from './onboarding.schemas.js';
import { OnboardingService } from './onboarding.service.js';

@Controller('lender')
@Authenticate({ providers: [LenderKeyProvider] })
export class LenderOnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Post('merchant-invites')
  invite(
    @CurrentUser('lenderId') lenderId: string,
    @Body({ schema: createInviteSchema }) body: CreateInvite,
  ) {
    return this.onboarding.invite(lenderId, body.mobile);
  }

  @Get('merchants')
  list(
    @CurrentUser('lenderId') lenderId: string,
    @Query({ schema: listMerchantsSchema }) query: ListMerchants,
  ) {
    return this.onboarding.list(lenderId, query);
  }

  @Get('merchants/:id')
  detail(
    @CurrentUser('lenderId') lenderId: string,
    @Param('id', { schema: merchantIdSchema }) id: string,
  ) {
    return this.onboarding.detail(lenderId, id);
  }

  @Post('merchants/:id/approve')
  @HttpCode(200)
  approve(
    @CurrentUser() principal: LenderPrincipal,
    @Param('id', { schema: merchantIdSchema }) id: string,
  ) {
    return this.onboarding.approve(principal, id);
  }
}

@Controller('merchant/signups')
export class MerchantSignupController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Post()
  @Public()
  register(
    @Body({ schema: merchantSignupSchema }) body: MerchantSignupRequest,
  ) {
    return this.onboarding.register(body);
  }
}
