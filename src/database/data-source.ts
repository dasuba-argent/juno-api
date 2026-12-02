import { DataSource } from 'typeorm';
import type { DataSourceOptions } from 'typeorm';
import { onboardingEntities } from '../onboarding/onboarding.entities.js';
import { MerchantIdentity } from '../merchant-auth/merchant-identity.entity.js';
import { MerchantIdentities1796173200000 } from './merchant-identities.migration.js';
import { Lending1796176800000 } from './lending.migration.js';
import { InitialOnboarding1764590400000 } from './initial-onboarding.migration.js';

export function databaseOptions(): DataSourceOptions {
  const url = process.env.DATABASE_URL;
  if (!url?.trim()) {
    throw new Error(
      'DATABASE_URL is required. Export it or put it in .env using .env.example.',
    );
  }

  return {
    type: 'postgres',
    url,
    entities: [...onboardingEntities, MerchantIdentity],
    migrations: [
      InitialOnboarding1764590400000,
      MerchantIdentities1796173200000,
      Lending1796176800000,
    ],
    synchronize: false,
  };
}

export function createDataSource(): DataSource {
  return new DataSource(databaseOptions());
}
