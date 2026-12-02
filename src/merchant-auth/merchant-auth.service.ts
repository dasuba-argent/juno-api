import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { MerchantSignup } from '../onboarding/onboarding.entities.js';
import { MerchantIdentity } from './merchant-identity.entity.js';
import type { VerifiedMerchantIdentity } from './merchant-token-verifier.js';

function merchantProfile(merchant: MerchantSignup) {
  return {
    id: merchant.id,
    storeName: merchant.storeName,
    mobile: merchant.mobile,
    status: merchant.approvedAt ? 'approved' : 'pending',
  };
}

@Injectable()
export class MerchantAuthService {
  constructor(
    @InjectRepository(MerchantSignup)
    private readonly merchants: Repository<MerchantSignup>,
    @InjectRepository(MerchantIdentity)
    private readonly identities: Repository<MerchantIdentity>,
  ) {}

  async login({ issuer, subject, mobile }: VerifiedMerchantIdentity) {
    const merchant = await this.merchants.findOneBy({ mobile });
    if (!merchant) {
      throw new ForbiddenException(
        'No merchant profile matches this identity.',
      );
    }

    // Both sides of the binding are unique. A concurrent claim may win, but
    // it cannot replace an existing binding to a different merchant or subject.
    await this.identities
      .createQueryBuilder()
      .insert()
      .values({ merchantId: merchant.id, issuer, subject })
      .orIgnore()
      .execute();
    const profile = await this.current({ issuer, subject, mobile });
    if (!profile) {
      throw new ForbiddenException(
        'No merchant profile matches this identity.',
      );
    }
    return profile;
  }

  async current({ issuer, subject, mobile }: VerifiedMerchantIdentity) {
    const identity = await this.identities.findOneBy({ issuer, subject });
    if (!identity) {
      return null;
    }

    const merchant = await this.merchants.findOneBy({
      id: identity.merchantId,
      mobile,
    });
    return merchant ? merchantProfile(merchant) : null;
  }
}
