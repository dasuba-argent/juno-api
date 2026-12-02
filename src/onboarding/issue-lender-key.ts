import '../load-local-env.js';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module.js';
import { LenderKeyProvider } from './lender-key.provider.js';
import { Lender, LenderApiKey } from './onboarding.entities.js';

const [slug, rawName, ...extra] = process.argv.slice(2);
const name = rawName?.trim();
if (
  !slug ||
  !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
  slug.length > 60 ||
  !name ||
  name.length > 160 ||
  extra.length
) {
  throw new Error('Usage: npm run lender:key -- <lender-slug> "<lender name>"');
}

const app = await NestFactory.createApplicationContext(AppModule, {
  logger: false,
  abortOnError: false,
});

try {
  const { key, id, hash } = app.get(LenderKeyProvider).generate();
  const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
  await app.get(DataSource).transaction(async (manager) => {
    await manager
      .createQueryBuilder()
      .insert()
      .into(Lender)
      .values({ id: randomUUID(), slug, name })
      .orIgnore()
      .execute();

    const lender = await manager.findOneByOrFail(Lender, { slug });
    if (lender.name !== name) {
      throw new Error('That lender slug already exists with a different name.');
    }

    await manager.insert(LenderApiKey, {
      id,
      lenderId: lender.id,
      hash,
      expiresAt,
    });
  });
  console.log(JSON.stringify({ keyId: id, key, expiresAt }));
} finally {
  await app.close();
}
