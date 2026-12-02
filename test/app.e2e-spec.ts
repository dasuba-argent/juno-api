import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { LenderKeyProvider } from '../src/onboarding/lender-key.provider.js';
import {
  Lender,
  LenderApiKey,
  MerchantInvite,
} from '../src/onboarding/onboarding.entities.js';

describe('Juno onboarding (e2e)', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const testDatabase = `juno_api_test_${randomUUID().replaceAll('-', '')}`;
  let admin: DataSource | undefined;
  let app: INestApplication<App> | undefined;
  let database: DataSource;
  let cerium: string;
  let harbor: string;
  let harborKeyId: string;

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) {
      throw new Error(
        'Set TEST_DATABASE_URL to a disposable PostgreSQL server.',
      );
    }
    admin = await new DataSource({ type: 'postgres', url }).initialize();
    await admin.query(`CREATE DATABASE "${testDatabase}"`);

    const testUrl = new URL(url);
    testUrl.pathname = `/${testDatabase}`;
    process.env.DATABASE_URL = testUrl.toString();
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();

    database = module.get(DataSource);
    await database.runMigrations();
    const keys = module.get(LenderKeyProvider);
    const createLender = async (slug: string, name: string) => {
      const lenderId = randomUUID();
      const key = keys.generate();
      await database.manager.insert(Lender, { id: lenderId, slug, name });
      await database.manager.insert(LenderApiKey, {
        id: key.id,
        lenderId,
        hash: key.hash,
        expiresAt: new Date(Date.now() + 60_000),
      });
      return key;
    };

    cerium = (await createLender('cerium', 'Cerium Lending')).key;
    const harborCredential = await createLender('harbor', 'Harbor Capital');
    harbor = harborCredential.key;
    harborKeyId = harborCredential.id;
  }, 20_000);

  afterAll(async () => {
    try {
      await app?.close();
      if (admin) {
        await admin.query(`DROP DATABASE IF EXISTS "${testDatabase}"`);
      }
    } finally {
      await admin?.destroy();
      if (originalDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = originalDatabaseUrl;
      }
    }
  });

  const client = () => request(app!.getHttpServer());
  const authorize = (key: string) => `Bearer ${key}`;

  async function issueInvite(key: string, mobile: string) {
    const response = await client()
      .post('/lender/merchant-invites')
      .set('Authorization', authorize(key))
      .send({ mobile })
      .expect(201);
    return response.body.token as string;
  }

  it('keeps the starter GET / public and protects lender routes', async () => {
    await client().get('/').expect(200).expect('Hello World!');
    await client().get('/lender/merchants').expect(401);
    await client()
      .post('/lender/merchant-invites')
      .set('Authorization', authorize(cerium))
      .send({ mobile: '123' })
      .expect(400);
  });

  it('assigns the invite to its lender and lets only that lender approve once', async () => {
    const token = await issueInvite(cerium, '0917 123 0001');
    const signup = {
      inviteToken: token,
      fullName: 'Amihan Example',
      storeName: 'Amihan Sari-Sari Store',
      storeAddress: 'Sample market stall',
      mobile: '+63 917 123 0001',
    };
    await client()
      .post('/merchant/signups')
      .send({ ...signup, mobile: '09171230009' })
      .expect(404);
    const attempts = await Promise.all([
      client().post('/merchant/signups').send(signup),
      client().post('/merchant/signups').send(signup),
    ]);
    expect(
      attempts
        .map(({ status }) => status)
        .sort((first, second) => first - second),
    ).toEqual([201, 409]);
    const { id } = attempts.find(({ status }) => status === 201)!.body as {
      id: string;
    };

    const ceriumList = await client()
      .get('/lender/merchants?status=pending')
      .set('Authorization', authorize(cerium))
      .expect(200);
    expect(ceriumList.body.merchants).toEqual([
      expect.objectContaining({
        id,
        mobile: '+639171230001',
        status: 'pending',
      }),
    ]);
    const harborList = await client()
      .get('/lender/merchants')
      .set('Authorization', authorize(harbor))
      .expect(200);
    expect(harborList.body.merchants).toEqual([]);
    await client()
      .get(`/lender/merchants/${id}`)
      .set('Authorization', authorize(harbor))
      .expect(404);
    await client()
      .post(`/lender/merchants/${id}/approve`)
      .set('Authorization', authorize(harbor))
      .expect(404);

    const first = await client()
      .post(`/lender/merchants/${id}/approve`)
      .set('Authorization', authorize(cerium))
      .expect(200);
    const retry = await client()
      .post(`/lender/merchants/${id}/approve`)
      .set('Authorization', authorize(cerium))
      .expect(200);
    expect(first.body).toMatchObject({ id, status: 'approved' });
    expect(first.body.approvedAt).toBeTruthy();
    expect(retry.body).toEqual(first.body);

    const additionalInvite = await issueInvite(harbor, '09171230001');
    await client()
      .post('/merchant/signups')
      .send({ ...signup, inviteToken: additionalInvite })
      .expect(409);
  });

  it('rejects expired invitations and revoked credentials', async () => {
    const token = await issueInvite(cerium, '09171230002');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await database.manager.update(
      MerchantInvite,
      { tokenHash },
      { expiresAt: new Date(0) },
    );
    await client()
      .post('/merchant/signups')
      .send({
        inviteToken: token,
        fullName: 'Tala Example',
        storeName: 'Tala Food Corner',
        storeAddress: 'Sample address',
        mobile: '09171230002',
      })
      .expect(404);

    await database.manager.update(
      LenderApiKey,
      { id: harborKeyId },
      { revokedAt: new Date() },
    );
    await client()
      .get('/lender/merchants')
      .set('Authorization', authorize(harbor))
      .expect(401);
  });
});
