import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DataSource, IsNull, MoreThan, Not, QueryFailedError } from 'typeorm';
import type { Repository } from 'typeorm';
import { MerchantInvite, MerchantSignup } from './onboarding.entities.js';
import type {
  ListMerchants,
  MerchantSignupRequest,
} from './onboarding.schemas.js';
import type { LenderPrincipal } from './lender-key.provider.js';

const inviteDurationMs = 24 * 60 * 60 * 1000;

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function merchantDetails(signup: MerchantSignup) {
  return {
    id: signup.id,
    fullName: signup.fullName,
    storeName: signup.storeName,
    storeAddress: signup.storeAddress,
    mobile: signup.mobile,
    status: signup.approvedAt ? 'approved' : 'pending',
    createdAt: signup.createdAt,
    approvedAt: signup.approvedAt,
  };
}

@Injectable()
export class OnboardingService {
  constructor(
    @InjectRepository(MerchantInvite)
    private readonly invites: Repository<MerchantInvite>,
    @InjectRepository(MerchantSignup)
    private readonly merchants: Repository<MerchantSignup>,
    private readonly database: DataSource,
  ) {}

  async invite(lenderId: string, mobile: string) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + inviteDurationMs);
    await this.invites.insert({
      id: randomUUID(),
      lenderId,
      mobile,
      tokenHash: hashToken(token),
      expiresAt,
    });
    return { token, expiresAt };
  }

  async register(request: MerchantSignupRequest) {
    const { inviteToken, fullName, storeName, storeAddress, mobile } = request;
    const id = randomUUID();
    try {
      await this.database.transaction(async (manager) => {
        const invite = await manager.findOne(MerchantInvite, {
          where: { tokenHash: hashToken(inviteToken), mobile },
          lock: { mode: 'pessimistic_write' },
        });
        if (!invite || invite.expiresAt.getTime() <= Date.now()) {
          throw new NotFoundException('Invitation is invalid or expired.');
        }

        await manager.insert(MerchantSignup, {
          id,
          inviteId: invite.id,
          lenderId: invite.lenderId,
          fullName,
          storeName,
          storeAddress,
          mobile,
          createdAt: new Date(),
        });
      });
    } catch (error) {
      if (error instanceof QueryFailedError) {
        const driverError = error.driverError as {
          code?: string;
          sqlMessage?: string;
        };
        if (driverError.code === 'ER_DUP_ENTRY') {
          if (
            driverError.sqlMessage?.includes('merchant_signups_invite_unique')
          ) {
            throw new ConflictException('Invitation has already been used.');
          }
          if (
            driverError.sqlMessage?.includes('merchant_signups_mobile_unique')
          ) {
            throw new ConflictException(
              'This mobile number already has a signup.',
            );
          }
        }
      }
      throw error;
    }
    return { id, status: 'pending' };
  }

  async list(lenderId: string, query: ListMerchants) {
    const limit = query.limit ?? 25;
    const rows = await this.merchants.find({
      where: {
        lenderId,
        ...(query.after && { id: MoreThan(query.after) }),
        ...(query.status && {
          approvedAt: query.status === 'pending' ? IsNull() : Not(IsNull()),
        }),
      },
      order: { id: 'ASC' },
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    return {
      merchants: page.map(merchantDetails),
      nextAfter: rows.length > limit ? page.at(-1)?.id : null,
    };
  }

  async detail(lenderId: string, id: string) {
    const merchant = await this.merchants.findOneBy({ id, lenderId });
    if (!merchant) {
      throw new NotFoundException('Merchant signup was not found.');
    }

    return merchantDetails(merchant);
  }

  async approve(principal: LenderPrincipal, id: string) {
    const { lenderId, keyId } = principal;
    await this.merchants.update(
      { id, lenderId, approvedAt: IsNull() },
      { approvedAt: new Date(), approvedByKeyId: keyId },
    );
    return this.detail(lenderId, id);
  }
}
