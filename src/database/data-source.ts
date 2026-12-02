import { readFileSync } from 'node:fs';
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

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(
      'DATABASE_URL must be a MySQL URL for a dedicated Juno database.',
    );
  }
  if (
    parsed.protocol !== 'mysql:' ||
    !parsed.hostname ||
    parsed.pathname.length <= 1
  ) {
    throw new Error(
      'DATABASE_URL must be a MySQL URL for a dedicated Juno database.',
    );
  }

  const caPath = process.env.DATABASE_CA_PATH;
  const ssl = caPath
    ? {
        ca: readFileSync(caPath),
        rejectUnauthorized: true,
        verifyIdentity: true,
      }
    : undefined;

  return {
    type: 'mysql',
    url,
    ssl,
    charset: 'utf8mb4',
    timezone: 'Z',
    supportBigNumbers: true,
    bigNumberStrings: false,
    entities: [...onboardingEntities, MerchantIdentity],
    migrations: [
      InitialOnboarding1764590400000,
      MerchantIdentities1796173200000,
      Lending1796176800000,
    ],
    // MySQL commits DDL independently of application transactions.
    migrationsTransactionMode: 'none',
    synchronize: false,
  };
}

export function createDataSource(): DataSource {
  return new DataSource(databaseOptions());
}
