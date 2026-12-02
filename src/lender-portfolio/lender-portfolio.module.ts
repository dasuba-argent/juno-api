import { Module } from '@nestjs/common';
import { LenderPortfolioController } from './lender-portfolio.controller.js';
import { LenderPortfolioService } from './lender-portfolio.service.js';

@Module({
  controllers: [LenderPortfolioController],
  providers: [LenderPortfolioService],
})
export class LenderPortfolioModule {}
