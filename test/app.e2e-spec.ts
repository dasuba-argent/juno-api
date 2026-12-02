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
  let keys: LenderKeyProvider;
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
  const testWalletPort = process.env.TEST_JUNO_WALLET_PORT;
  const walletPort = testWalletPort ?? '39993';
  const walletToken =
    process.env.TEST_JUNO_WALLET_TOKEN ??
    'test-only-wallet-connection-credential';
  const walletUrl = `http://127.0.0.1:${walletPort}/invoke`;
  const walletFixture = {
    id: '1',
    reference: 'settlement:postman-test',
    direction: 'credit',
    amountCentavos: 847800,
    availableCentavos: 847800,
    createdAt: '2026-12-02T01:00:00.000Z',
  };
  let testWalletMerchantId: string | undefined;

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) {
      throw new Error('Set TEST_DATABASE_URL to a disposable MySQL server.');
    }
    admin = await new DataSource({ type: 'mysql', url }).initialize();
    await admin.query(
      `CREATE DATABASE ${admin.driver.escape(testDatabase)} CHARACTER SET utf8mb4`,
    );

    const testUrl = new URL(url);
    testUrl.pathname = `/${testDatabase}`;
    process.env.DATABASE_URL = testUrl.toString();
    vi.stubEnv('JUNO_MERCHANT_MOCK_CODE', undefined);
    vi.stubEnv('JUNO_MERCHANT_MOCK_MOBILES', undefined);
    vi.stubEnv('JUNO_MERCHANT_MOCK_SECRET', undefined);
    vi.stubEnv('JUNO_MERCHANT_ISSUER', issuer);
    vi.stubEnv('JUNO_MERCHANT_AUDIENCE', audience);
    vi.stubEnv('JUNO_MERCHANT_JWKS_URL', jwksUrl);
    vi.stubEnv('JUNO_WALLET_FUNCTION_ARN', undefined);
    vi.stubEnv('JUNO_WALLET_LOCAL_PORT', walletPort);
    vi.stubEnv('JUNO_WALLET_LOCAL_TOKEN', walletToken);
    const fetch = globalThis.fetch;
    const jwk = {
      ...publicKey.export({ format: 'jwk' }),
      kid: signingOptions.kid,
      alg: 'RS256',
    };
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      if (input === jwksUrl)
        return Promise.resolve(Response.json({ keys: [jwk] }));
      if (input !== walletUrl || testWalletPort) return fetch(input, init);

      expect(new Headers(init?.headers).get('Authorization')).toBe(
        `Bearer ${walletToken}`,
      );
      if (typeof init?.body !== 'string') {
        throw new Error('Expected a wallet JSON request.');
      }
      const payload = JSON.parse(init.body) as {
        merchantId: string;
        operation: string;
        limit?: number;
        beforeId?: string;
      };
      const matchingWallet = payload.merchantId === testWalletMerchantId;
      const body =
        payload.operation === 'getBalance'
          ? {
              ok: true,
              availableCentavos: matchingWallet
                ? walletFixture.availableCentavos
                : 0,
            }
          : {
              ok: true,
              transactions:
                matchingWallet && !payload.beforeId ? [walletFixture] : [],
              nextBeforeId: null,
            };
      return Promise.resolve(Response.json(body));
    });
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();

    database = module.get(DataSource);
    await database.runMigrations();
    keys = module.get(LenderKeyProvider);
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
        await admin.query(
          `DROP DATABASE IF EXISTS ${admin.driver.escape(testDatabase)}`,
        );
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

  async function issueLenderKey(lenderId: string) {
    const key = keys.generate();
    await database.manager.insert(LenderApiKey, {
      id: key.id,
      lenderId,
      hash: key.hash,
      expiresAt: new Date(Date.now() + 60_000),
    });
    return key.key;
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

  it('reviews scoped KYC, records a loan, and accounts for sales and repayments', async () => {
    const terms = {
      maximumPrincipalCentavos: 2500000,
      dailyDeductionBasisPoints: 1000,
    };
    const lender = authorize(cerium);
    const harborLender = await database.manager.findOneByOrFail(Lender, {
      slug: 'harbor',
    });
    const otherKey = await issueLenderKey(harborLender.id);
    const other = authorize(otherKey);

    await client()
      .get('/lender/loan-terms')
      .set('Authorization', lender)
      .expect(200, { terms: null });
    await client()
      .put('/lender/loan-terms')
      .set('Authorization', lender)
      .send(terms)
      .expect(200, { terms });
    await client()
      .get('/lender/loan-terms')
      .set('Authorization', other)
      .expect(200, { terms: null });

    const mobile = '09171230006';
    const inviteToken = await issueInvite(cerium, mobile);
    const signup = await client()
      .post('/merchant/signups')
      .send({
        inviteToken,
        mobile,
        fullName: 'Test Borrower',
        storeName: 'Borrower Store',
        storeAddress: 'Market Stall A',
      })
      .expect(201);
    const { id: merchantId } = signup.body as { id: string };
    const token = signer.sign({
      sub: 'borrowing-merchant',
      phone_number: '+639171230006',
      phone_number_verified: true,
    });
    const merchant = authorize(token);
    await client()
      .post('/merchant/login')
      .set('Authorization', merchant)
      .expect(200);
    const document = Buffer.from('%PDF-1.4\nfixture');
    const submit = (identityDocument = document) =>
      client()
        .post('/merchant/loan-applications')
        .set('Authorization', merchant)
        .field('requestedPrincipalCentavos', '1000000')
        .field('homeAddress', 'Example Street')
        .field('birthdate', '1995-04-21')
        .field('idType', 'Government ID')
        .attach('identity', identityDocument, 'identity.pdf')
        .attach('businessPermit', document, 'permit.pdf');
    await submit().expect(403);
    await client()
      .post(`/lender/merchants/${merchantId}/approve`)
      .set('Authorization', lender)
      .expect(200);
    await submit(Buffer.from('plain text')).expect(400);
    const application = await submit().expect(201);
    const { id } = application.body as { id: string };
    await submit().expect(409);

    const path = `/lender/loan-applications/${id}`;
    const readOverview = () =>
      client().get('/lender/overview').set('Authorization', lender);
    const pending = await readOverview().expect(200);
    expect(pending.body).toMatchObject({
      pendingLoans: 1,
      activeLoans: 0,
      qrSalesCentavos: '0',
      repaymentsCentavos: '0',
      outstandingCentavos: '0',
      maximumPrincipalCentavos: 2500000,
      dailyDeductionBasisPoints: 1000,
    });
    await client()
      .get('/lender/loan-applications?status=pending')
      .set('Authorization', other)
      .expect(200, { applications: [], nextAfter: null });
    await client().get(path).set('Authorization', other).expect(404);
    await client()
      .get(`${path}/documents/identity`)
      .set('Authorization', other)
      .expect(404);
    const review = await client()
      .get(path)
      .set('Authorization', lender)
      .expect(200);
    expect(review.body).toMatchObject({
      status: 'pending',
      requiredSalesDays: 7,
      qualifyingSalesDays: 0,
      kyc: {
        fullName: 'Test Borrower',
        storeName: 'Borrower Store',
        storeAddress: 'Market Stall A',
        homeAddress: 'Example Street',
        birthdate: '1995-04-21',
        idType: 'Government ID',
      },
    });
    await client()
      .get(`${path}/documents/identity`)
      .set('Authorization', lender)
      .expect('Content-Disposition', 'attachment; filename="identity.pdf"')
      .expect(200);
    const offer = { principalCentavos: 900000, totalRepaymentCentavos: 950000 };
    const offerLoan = () =>
      client().post(`${path}/offer`).set('Authorization', lender).send(offer);
    await client()
      .post(`${path}/offer`)
      .set('Authorization', other)
      .send(offer)
      .expect(404);
    await offerLoan().expect(409);
    for (const [index, offset] of [1, 2, 3, 4, 5, 6, 6, -1].entries()) {
      await database.sql`
        INSERT INTO merchant_qr_sales (id, merchant_id, reference, amount_centavos, received_at)
        VALUES (${randomUUID()}, ${merchantId}, ${`loan-test-sale-${index}`}, 10000,
          TIMESTAMP(DATE_SUB(DATE(DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 8 HOUR)), INTERVAL ${offset} DAY)))
      `;
    }
    await offerLoan().expect(409);
    await database.sql`
      INSERT INTO merchant_qr_sales (id, merchant_id, reference, amount_centavos, received_at)
      VALUES (${randomUUID()}, ${merchantId}, 'loan-test-sale-seventh', 10000, UTC_TIMESTAMP(3) - INTERVAL 7 DAY)
    `;

    const offered = await offerLoan().expect(200);
    expect(offered.body).toMatchObject({
      status: 'offered',
      offer: { ...offer, dailyDeductionBasisPoints: 1000 },
    });
    await client()
      .put('/lender/loan-terms')
      .set('Authorization', lender)
      .send({ ...terms, dailyDeductionBasisPoints: 1500 })
      .expect(200);
    const retriedOffer = await offerLoan().expect(200);
    expect(retriedOffer.body).toEqual(offered.body);
    const recordDisbursement = () =>
      client()
        .post(`${path}/disbursement`)
        .set('Authorization', lender)
        .send({ method: 'cash', reference: 'cash-receipt-1' });
    await recordDisbursement().expect(409);
    await client()
      .post(`/merchant/loan-applications/${id}/accept`)
      .set('Authorization', merchant)
      .expect(200);
    const disbursed = await recordDisbursement().expect(200);
    expect(disbursed.body).toMatchObject({
      status: 'disbursed',
      disbursement: { method: 'cash', reference: 'cash-receipt-1' },
    });
    const retry = await recordDisbursement().expect(200);
    expect(retry.body).toEqual(disbursed.body);
    await submit().expect(409);
    const borrowerView = await client()
      .get('/merchant/loan-applications')
      .set('Authorization', merchant)
      .expect(200);
    expect(borrowerView.body).toMatchObject({
      applications: [{ id, status: 'disbursed' }],
    });

    const beforePayment = await readOverview().expect(200);
    expect(beforePayment.body).toMatchObject({
      pendingLoans: 0,
      activeLoans: 1,
      qrSalesCentavos: '80000',
      repaymentsCentavos: '0',
      outstandingCentavos: '950000',
    });
    await database.sql`
      INSERT INTO loan_repayments (id, application_id, reference, amount_centavos, applied_at)
      VALUES (${randomUUID()}, ${id}, 'settlement-first', 3000, UTC_TIMESTAMP(3) - INTERVAL 2 DAY),
        (${randomUUID()}, ${id}, 'settlement-second', 5000, UTC_TIMESTAMP(3) - INTERVAL 1 DAY)
    `;
    const afterPayment = await readOverview().expect(200);
    expect(afterPayment.body).toMatchObject({
      lenderName: 'Cerium Lending',
      activeLoans: 1,
      qrSalesCentavos: '80000',
      repaymentsCentavos: '8000',
      outstandingCentavos: '942000',
      dailyDeductionBasisPoints: 1500,
    });
    const lenderNetwork = await client()
      .get('/lender/sales-and-repayments')
      .set('Authorization', lender)
      .expect(200);
    expect(lenderNetwork.body.merchants).toContainEqual({
      id: merchantId,
      storeName: 'Borrower Store',
      qrSalesCentavos: '80000',
      repaymentsCentavos: '8000',
      outstandingCentavos: '942000',
    });
    await client()
      .get('/lender/sales-and-repayments')
      .set('Authorization', other)
      .expect(200, {
        merchants: [],
        nextAfter: null,
      });
    const otherOverview = await client()
      .get('/lender/overview')
      .set('Authorization', other)
      .expect(200);
    expect(otherOverview.body).toMatchObject({
      lenderName: 'Harbor Capital',
      activeLoans: 0,
      qrSalesCentavos: '0',
      repaymentsCentavos: '0',
      outstandingCentavos: '0',
    });
    const activityPath = `/lender/merchants/${merchantId}/activity`;
    await client().get(activityPath).set('Authorization', other).expect(404);
    const activity = await client()
      .get(activityPath)
      .query({ limit: 1 })
      .set('Authorization', lender)
      .expect(200);
    expect(activity.body).toMatchObject({
      merchant: { id: merchantId },
      sales: [
        {
          reference: 'loan-test-sale-0',
          businessDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        },
      ],
      repayments: [
        {
          applicationId: id,
          reference: 'settlement-second',
          amountCentavos: 5000,
        },
      ],
      nextSalesAfter: expect.any(String),
      nextRepaymentsAfter: expect.any(String),
    });
    const { nextSalesAfter: salesAfter, nextRepaymentsAfter: repaymentsAfter } =
      activity.body as {
        nextSalesAfter: string;
        nextRepaymentsAfter: string;
      };
    const older = await client()
      .get(activityPath)
      .query({ limit: 1, salesAfter, repaymentsAfter })
      .set('Authorization', lender)
      .expect(200);
    expect(older.body).toMatchObject({
      sales: [{ reference: 'loan-test-sale-1' }],
      repayments: [{ reference: 'settlement-first', amountCentavos: 3000 }],
      nextRepaymentsAfter: null,
    });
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

  it('returns the signed-in merchant’s available balance and wallet history', async () => {
    const mobile = '09171230009';
    const inviteToken = await issueInvite(cerium, mobile);
    const signup = await client()
      .post('/merchant/signups')
      .send({
        inviteToken,
        mobile,
        fullName: 'Wallet Example',
        storeName: 'Wallet Test Store',
        storeAddress: 'Sample address',
      })
      .expect(201);
    const { id } = signup.body as { id: string };
    const token = signer.sign({
      sub: 'wallet-test-merchant',
      phone_number: '+639171230009',
      phone_number_verified: true,
    });
    const auth = authorize(token);
    await client()
      .post('/merchant/login')
      .set('Authorization', auth)
      .expect(200);

    const balanceUrl = '/merchant/wallet/balance';
    const historyUrl = '/merchant/wallet/transactions';
    await client().get(balanceUrl).expect(401);
    await client()
      .get(balanceUrl)
      .set('Authorization', authorize(cerium))
      .expect(401);
    await client()
      .get(historyUrl)
      .query({ merchantId: randomUUID() })
      .set('Authorization', auth)
      .expect(400);
    await client()
      .get(historyUrl)
      .query({ beforeId: '18446744073709551616' })
      .set('Authorization', auth)
      .expect(400);
    await client()
      .get(balanceUrl)
      .set('Authorization', auth)
      .expect(200, { availableCentavos: 0 });

    testWalletMerchantId = id;
    if (testWalletPort) {
      const credit = await fetch(walletUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${walletToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          operation: 'credit',
          merchantId: id,
          reference: walletFixture.reference,
          amountCentavos: walletFixture.amountCentavos,
        }),
      });
      expect(credit.status).toBe(200);
      expect(await credit.json()).toMatchObject({
        ok: true,
        availableCentavos: 847800,
      });
    }
    await client()
      .get(balanceUrl)
      .set('Authorization', auth)
      .expect('Cache-Control', 'no-store')
      .expect(200, { availableCentavos: 847800 });
    const history = await client()
      .get(historyUrl)
      .query({ limit: 1 })
      .set('Authorization', auth)
      .expect(200);
    expect(history.body).toMatchObject({
      transactions: [
        {
          reference: walletFixture.reference,
          direction: 'credit',
          amountCentavos: 847800,
        },
      ],
      nextBeforeId: null,
    });
  });
});
