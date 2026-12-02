import { Controller, Get, Param, Query } from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { LenderKeyProvider } from '../onboarding/lender-key.provider.js';
import { merchantIdSchema } from '../onboarding/onboarding.schemas.js';
import {
  merchantActivityQuerySchema,
  networkPortfolioQuerySchema,
} from './lender-portfolio.schemas.js';
import type {
  MerchantActivityQuery,
  NetworkPortfolioQuery,
} from './lender-portfolio.schemas.js';
import { LenderPortfolioService } from './lender-portfolio.service.js';

@Controller('lender')
@Authenticate({ providers: [LenderKeyProvider] })
export class LenderPortfolioController {
  constructor(private readonly portfolio: LenderPortfolioService) {}

  @Get('overview')
  overview(@CurrentUser('lenderId') lenderId: string) {
    return this.portfolio.overview(lenderId);
  }

  @Get('sales-and-repayments')
  network(
    @CurrentUser('lenderId') lenderId: string,
    @Query({ schema: networkPortfolioQuerySchema })
    query: NetworkPortfolioQuery,
  ) {
    return this.portfolio.network(lenderId, query);
  }

  @Get('merchants/:id/activity')
  activity(
    @CurrentUser('lenderId') lenderId: string,
    @Param('id', { schema: merchantIdSchema }) merchantId: string,
    @Query({ schema: merchantActivityQuerySchema })
    query: MerchantActivityQuery,
  ) {
    return this.portfolio.activity(lenderId, merchantId, query);
  }
}
