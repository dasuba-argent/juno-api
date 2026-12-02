import { Module } from '@nestjs/common';
import {
  LenderLoansController,
  MerchantLoansController,
} from './lending.controller.js';
import { LendingService } from './lending.service.js';

@Module({
  controllers: [LenderLoansController, MerchantLoansController],
  providers: [LendingService],
})
export class LendingModule {}
