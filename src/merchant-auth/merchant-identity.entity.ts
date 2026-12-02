import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('merchant_identities')
export class MerchantIdentity {
  @PrimaryColumn('uuid', { name: 'merchant_id' })
  merchantId: string;

  @Column('varchar')
  issuer: string;

  @Column('varchar')
  subject: string;
}
