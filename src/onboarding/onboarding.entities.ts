import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('lenders')
export class Lender {
  @PrimaryColumn('char', { length: 36 })
  id: string;

  @Column('varchar')
  slug: string;

  @Column('varchar')
  name: string;
}

@Entity('lender_api_keys')
export class LenderApiKey {
  @PrimaryColumn('varchar')
  id: string;

  @Column('char', { name: 'lender_id', length: 36 })
  lenderId: string;

  @Column('varchar', { select: false })
  hash: string;

  @Column('datetime', { precision: 3, name: 'expires_at' })
  expiresAt: Date;

  @Column('datetime', { precision: 3, name: 'revoked_at', nullable: true })
  revokedAt: Date | null;
}

@Entity('merchant_invites')
export class MerchantInvite {
  @PrimaryColumn('char', { length: 36 })
  id: string;

  @Column('char', { name: 'lender_id', length: 36 })
  lenderId: string;

  @Column('varchar', { name: 'token_hash', select: false })
  tokenHash: string;

  @Column('varchar')
  mobile: string;

  @Column('datetime', { precision: 3, name: 'expires_at' })
  expiresAt: Date;
}

@Entity('merchant_signups')
export class MerchantSignup {
  @PrimaryColumn('char', { length: 36 })
  id: string;

  @Column('char', { name: 'invite_id', length: 36 })
  inviteId: string;

  @Column('char', { name: 'lender_id', length: 36 })
  lenderId: string;

  @Column('varchar', { name: 'full_name' })
  fullName: string;

  @Column('varchar', { name: 'store_name' })
  storeName: string;

  @Column('varchar', { name: 'store_address' })
  storeAddress: string;

  @Column('varchar')
  mobile: string;

  @Column('datetime', { precision: 3, name: 'created_at' })
  createdAt: Date;

  @Column('datetime', { precision: 3, name: 'approved_at', nullable: true })
  approvedAt: Date | null;

  @Column('varchar', { name: 'approved_by_key_id', nullable: true })
  approvedByKeyId: string | null;
}

export const onboardingEntities = [
  Lender,
  LenderApiKey,
  MerchantInvite,
  MerchantSignup,
];
