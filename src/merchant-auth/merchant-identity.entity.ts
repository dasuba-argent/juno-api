import { Column, Entity, PrimaryColumn } from 'typeorm';

const identityText = {
  to: (value: string) => Buffer.from(value),
  from: (value: Buffer) => value.toString('utf8'),
};

@Entity('merchant_identities')
export class MerchantIdentity {
  @PrimaryColumn('char', { name: 'merchant_id', length: 36 })
  merchantId: string;

  @Column('varbinary', { length: 1020, transformer: identityText })
  issuer: string;

  @Column('varbinary', { length: 1020, transformer: identityText })
  subject: string;
}
