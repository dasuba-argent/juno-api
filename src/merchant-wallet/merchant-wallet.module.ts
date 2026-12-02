import { Module } from '@nestjs/common';
import { MerchantWalletController } from './merchant-wallet.controller.js';
import { WalletClient } from './wallet-client.js';

@Module({
  controllers: [MerchantWalletController],
  providers: [WalletClient],
})
export class MerchantWalletModule {}
