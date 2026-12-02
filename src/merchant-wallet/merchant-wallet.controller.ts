import { Controller, Get, Header, Query } from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { MerchantAuthProvider } from '../merchant-auth/merchant-auth.provider.js';
import { walletHistoryQuery } from './merchant-wallet.schemas.js';
import type { WalletHistoryQuery } from './merchant-wallet.schemas.js';
import { WalletClient } from './wallet-client.js';

@Controller('merchant/wallet')
@Authenticate({ providers: [MerchantAuthProvider] })
export class MerchantWalletController {
  constructor(private readonly wallet: WalletClient) {}

  @Get('balance')
  @Header('Cache-Control', 'no-store')
  balance(@CurrentUser('id') merchantId: string) {
    return this.wallet.balance(merchantId);
  }

  @Get('transactions')
  @Header('Cache-Control', 'no-store')
  transactions(
    @CurrentUser('id') merchantId: string,
    @Query({ schema: walletHistoryQuery }) query: WalletHistoryQuery,
  ) {
    return this.wallet.transactions(merchantId, query);
  }
}
