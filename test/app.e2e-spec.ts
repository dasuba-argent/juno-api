import { JwtSigner } from '@nestjs/authentication';
import { type JwtClaims } from '@nestjs/authentication';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
} from 'node:crypto';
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

describe('Juno API (e2e)', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const testDatabase = `juno_api_test_${randomUUID().replaceAll('-', '')}`;
  let admin: DataSource | undefined;
  let app: INestApplication<App> | undefined;
  let database: DataSource;
  let cerium: string;
  let harbor: string;
  let harborKeyId: string;
  const issuer = 'https://merchant-idp.example';
  const audience = 'https://juno-api.example/merchant';
  const jwksUrl = `${issuer}/.well-known/jwks.json`;
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const signingOptions = {
    issuer,
    audience,
    type: 'at+jwt',
    kid: 'merchant-test-key',
    key: privateKey,
  };
  const signer = new JwtSigner(signingOptions);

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
    vi.stubEnv('JUNO_MERCHANT_MOCK_CODE', undefined);
    vi.stubEnv('JUNO_MERCHANT_MOCK_MOBILES', undefined);
    vi.stubEnv('JUNO_MERCHANT_MOCK_SECRET', undefined);
    vi.stubEnv('JUNO_MERCHANT_ISSUER', issuer);
    vi.stubEnv('JUNO_MERCHANT_AUDIENCE', audience);
    vi.stubEnv('JUNO_MERCHANT_JWKS_URL', jwksUrl);
    const fetch = globalThis.fetch;
    const jwk = {
      ...publicKey.export({ format: 'jwk' }),
      kid: signingOptions.kid,
      alg: 'RS256',
    };
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
      input === jwksUrl
        ? Promise.resolve(Response.json({ keys: [jwk] }))
        : fetch(input, init),
    );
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
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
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

  it('signs a verified merchant in and returns their current signup status', async () => {
    const inviteToken = await issueInvite(cerium, '09171230003');
    const signup = await client()
      .post('/merchant/signups')
      .send({
        inviteToken,
        fullName: 'Luntian Example',
        storeName: 'Luntian Mini Mart',
        storeAddress: 'Sample market stall',
        mobile: '09171230003',
      })
      .expect(201);
    const { id } = signup.body as { id: string };
    const claims = {
      sub: 'luntian-identity',
      phone_number: '+639171230003',
      phone_number_verified: true,
    };
    const merchantToken = signer.sign(claims);
    await client()
      .get('/merchant/me')
      .set('Authorization', authorize(merchantToken))
      .expect(401);
    const logins = await Promise.all([
      client()
        .post('/merchant/login')
        .set('Authorization', authorize(merchantToken)),
      client()
        .post('/merchant/login')
        .set('Authorization', authorize(merchantToken)),
    ]);
    for (const response of logins) {
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        id,
        storeName: 'Luntian Mini Mart',
        mobile: claims.phone_number,
        status: 'pending',
      });
    }
    await client()
      .post(`/lender/merchants/${id}/approve`)
      .set('Authorization', authorize(cerium))
      .expect(200);
    const profile = await client()
      .get('/merchant/me')
      .set('Authorization', authorize(merchantToken))
      .expect(200);
    expect(profile.body).toEqual({ ...logins[0].body, status: 'approved' });
    await client()
      .get('/lender/merchants')
      .set('Authorization', authorize(merchantToken))
      .expect(401);
    await client()
      .get('/merchant/me')
      .set('Authorization', authorize(cerium))
      .expect(401);

    const sameNumberNewSubject = signer.sign({
      ...claims,
      sub: 'different-identity',
    });
    await client()
      .post('/merchant/login')
      .set('Authorization', authorize(sameNumberNewSubject))
      .expect(403);
    const changedNumberToken = signer.sign({
      ...claims,
      phone_number: '+639171230001',
    });
    await client()
      .post('/merchant/login')
      .set('Authorization', authorize(changedNumberToken))
      .expect(403);
    await client()
      .get('/merchant/me')
      .set('Authorization', authorize(changedNumberToken))
      .expect(401);
  });

  it('requires the right issuer, audience, signature, token type, and verified mobile', async () => {
    const claims: JwtClaims = {
      sub: 'merchant-identity',
      phone_number: '+639171230001',
      phone_number_verified: true,
    };
    const otherKey = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    }).privateKey;
    const expired = new JwtSigner({
      ...signingOptions,
      now: () => Date.now() - 120000,
      ttl: '1m',
    });
    const invalid = [
      signer.sign({ ...claims, phone_number_verified: false }),
      new JwtSigner({
        ...signingOptions,
        issuer: 'https://other-idp.example',
      }).sign(claims),
      new JwtSigner({ ...signingOptions, audience: 'other-client' }).sign(
        claims,
      ),
      new JwtSigner({ ...signingOptions, key: otherKey }).sign(claims),
      new JwtSigner({ ...signingOptions, type: 'JWT' }).sign(claims),
      expired.sign(claims),
    ];
    await client().post('/merchant/login').expect(401);
    for (const token of invalid) {
      await client()
        .post('/merchant/login')
        .set('Authorization', authorize(token))
        .expect(401);
    }
  });

  it('uses mock verification to sign a test merchant in without an SMS provider', async () => {
    const endpoint = '/merchant/mobile-verifications/mock';
    const mockCode = '068241';
    const mobile = '09171230004';
    const inviteToken = await issueInvite(cerium, mobile);
    const signup = await client()
      .post('/merchant/signups')
      .send({
        inviteToken,
        fullName: 'Mock Merchant',
        storeName: 'Mock Market Stall',
        storeAddress: 'Sample market',
        mobile,
      })
      .expect(201);
    await client().post(endpoint).send({ mobile, code: mockCode }).expect(404);

    vi.stubEnv('JUNO_MERCHANT_ISSUER', undefined);
    vi.stubEnv('JUNO_MERCHANT_AUDIENCE', undefined);
    vi.stubEnv('JUNO_MERCHANT_JWKS_URL', undefined);
    vi.stubEnv('JUNO_MERCHANT_MOCK_CODE', mockCode);
    vi.stubEnv('JUNO_MERCHANT_MOCK_MOBILES', '+63 917 123 0004');
    vi.stubEnv('JUNO_MERCHANT_MOCK_SECRET', randomBytes(32).toString('hex'));
    let mockApp: INestApplication<App> | undefined;
    try {
      const module = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();
      mockApp = module.createNestApplication();
      await mockApp.init();
      const mockClient = request(mockApp.getHttpServer());
      await mockClient
        .post(endpoint)
        .send({ mobile, code: '999999' })
        .expect(401);
      await mockClient
        .post(endpoint)
        .send({ mobile: '09171230005', code: mockCode })
        .expect(401);
      const verification = await mockClient
        .post(endpoint)
        .send({ mobile, code: mockCode })
        .expect(200);
      const { accessToken, expiresIn } = verification.body as {
        accessToken: string;
        expiresIn: number;
      };
      expect(expiresIn).toBe(900);
      const { iat, exp } = JSON.parse(
        Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8'),
      ) as { iat: number; exp: number };
      expect(exp - iat).toBe(expiresIn);

      const login = await mockClient
        .post('/merchant/login')
        .set('Authorization', authorize(accessToken))
        .expect(200);
      expect(login.body).toEqual({
        id: (signup.body as { id: string }).id,
        storeName: 'Mock Market Stall',
        mobile: '+639171230004',
        status: 'pending',
      });
      const profile = await mockClient
        .get('/merchant/me')
        .set('Authorization', authorize(accessToken))
        .expect(200);
      expect(profile.body).toEqual(login.body);
      await client()
        .post('/merchant/login')
        .set('Authorization', authorize(accessToken))
        .expect(401);
    } finally {
      await mockApp?.close();
      vi.stubEnv('JUNO_MERCHANT_ISSUER', issuer);
      vi.stubEnv('JUNO_MERCHANT_AUDIENCE', audience);
      vi.stubEnv('JUNO_MERCHANT_JWKS_URL', jwksUrl);
      vi.stubEnv('JUNO_MERCHANT_MOCK_CODE', undefined);
      vi.stubEnv('JUNO_MERCHANT_MOCK_MOBILES', undefined);
      vi.stubEnv('JUNO_MERCHANT_MOCK_SECRET', undefined);
    }
  });
});
