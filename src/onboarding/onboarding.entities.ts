import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

@Entity('lenders')
export class Lender {
  @PrimaryColumn('uuid')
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

  @Column('uuid', { name: 'lender_id' })
  lenderId: string;

  @Column('varchar', { select: false })
  hash: string;

  @Column('timestamptz', { name: 'expires_at' })
  expiresAt: Date;

  @Column('timestamptz', { name: 'revoked_at', nullable: true })
  revokedAt: Date | null;
}

@Entity('merchant_invites')
export class MerchantInvite {
  @PrimaryColumn('uuid')
  id: string;

  @Column('uuid', { name: 'lender_id' })
  lenderId: string;

  @Column('varchar', { name: 'token_hash', select: false })
  tokenHash: string;

  @Column('varchar')
  mobile: string;

  @Column('timestamptz', { name: 'expires_at' })
  expiresAt: Date;
}

@Entity('merchant_signups')
export class MerchantSignup {
  @PrimaryColumn('uuid')
  id: string;

  @Column('uuid', { name: 'invite_id' })
  inviteId: string;

  @Column('uuid', { name: 'lender_id' })
  lenderId: string;

  @Column('varchar', { name: 'full_name' })
  fullName: string;

  @Column('varchar', { name: 'store_name' })
  storeName: string;

  @Column('varchar', { name: 'store_address' })
  storeAddress: string;

  @Column('varchar')
  mobile: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column('timestamptz', { name: 'approved_at', nullable: true })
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
