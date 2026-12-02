import { DataSource } from 'typeorm';
import type { DataSourceOptions } from 'typeorm';
import { onboardingEntities } from '../onboarding/onboarding.entities.js';
import { InitialOnboarding1764590400000 } from './initial-onboarding.migration.js';

export function databaseOptions(): DataSourceOptions {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is required.');
  }

  return {
    type: 'postgres',
    url,
    entities: onboardingEntities,
    migrations: [InitialOnboarding1764590400000],
    synchronize: false,
  };
}

export function createDataSource(): DataSource {
  return new DataSource(databaseOptions());
}
