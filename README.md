<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

Juno’s NestJS API. The API supports lender invitations, merchant signup review, and merchant sign-in.

### Merchant onboarding

Set `DATABASE_URL` to the Juno application MySQL database. For local development, copy `.env.example` to `.env` and replace the URL with your MySQL connection. The API, migration command, and lender key command read `.env` from the project directory. Exported environment values take precedence.

On staging, provision a dedicated `juno_stg` database and Juno credentials with access only to that database. Juno can use the same MySQL server as Phoenix staging. Set `DATABASE_CA_PATH` to the AWS RDS CA bundle to enable TLS with certificate and hostname verification. An operator with schema permissions runs the migration before starting the API.

These migrations create the MySQL schema. If an existing PostgreSQL environment holds Juno records, move that data separately when cutting over.

```bash
cp -n .env.example .env
# Edit DATABASE_URL in .env before running the commands below.
npm ci
npm run build
npm run db:migrate
npm run lender:key -- cerium "Cerium Lending"
npm run start:prod
```

The key command provisions a lender on first use and issues a 90-day server-side credential. Save the key securely when it is printed. Requests to lender routes use `Authorization: Bearer <key>`. An operator can revoke the key by setting `revoked_at` on its `lender_api_keys` row using the returned `keyId`.

| Method and path | Behavior |
| --- | --- |
| `POST /lender/merchant-invites` | Send `{ "mobile": "09171230001" }` to create a single-use invite that expires in 24 hours. The response contains the token to send to the intended merchant. |
| `POST /merchant/signups` | Send `inviteToken`, `mobile`, `fullName`, `storeName`, and `storeAddress`. The invite sets the lender and the signup starts pending. |
| `GET /lender/merchants` | List the current lender’s signups. Filter with `status=pending` or `status=approved`. Pass `nextAfter` as `after` to read the next page. |
| `GET /lender/merchants/:id` | Read a signup in the current lender’s network. |
| `POST /lender/merchants/:id/approve` | Approve a signup in the lender’s network. A retry returns the existing approval. |

The invite number ties the signup to the intended record. Lender keys are for server-side callers.

### Merchant sign-in

The merchant portal authenticates with your identity provider and sends its access token in `Authorization: Bearer <token>`. Configure the API with:

- `JUNO_MERCHANT_ISSUER`, the exact HTTPS issuer in the access token.
- `JUNO_MERCHANT_AUDIENCE`, the dedicated audience for the Juno merchant API.
- `JUNO_MERCHANT_JWKS_URL`, the HTTPS URL of the issuer’s signing keys.

Use a provider configured to issue a signed JWT with type `at+jwt` and claims `sub`, `exp`, and `phone_number` in Philippine E.164 format with `phone_number_verified: true`. The provider handles phone verification and token issuance. Apply the database migration before enabling merchant sign-in. With neither identity provider nor mock verification configured, merchant sign-in is disabled.

| Method and path | Behavior |
| --- | --- |
| `POST /merchant/login` | Match a verified mobile to an existing signup and bind the issuer and subject on first sign-in. A different identity cannot take over the binding by presenting the same number. |
| `GET /merchant/me` | Return the signed-in merchant’s profile and current pending or approved status. |


#### Mock mobile verification

Use a development or staging database with fictional merchant records. To start in mock mode, leave the identity provider settings unset and set:

- `NODE_ENV` to `development` or `staging`.
- `JUNO_MERCHANT_MOCK_MOBILES` to a comma-separated list of allowed test numbers.
- `JUNO_MERCHANT_MOCK_CODE` to the six-digit code shared with testers.
- `JUNO_MERCHANT_MOCK_SECRET` to a random secret of at least 32 bytes, for example one generated with `openssl rand -hex 32`.

After creating the merchant signup, send its mobile number and test code to `POST /merchant/mobile-verifications/mock`. The JSON body accepts `mobile` and `code` as strings. The endpoint sends no SMS and returns `accessToken` and `expiresIn` in seconds. Use that token as a bearer token on `POST /merchant/login` and `GET /merchant/me`. Mock tokens expire after 15 minutes.

Production startup rejects mock configuration. Use fresh test signups when switching a test environment to a real issuer because merchant profiles bind to the issuer and subject from their first sign-in.


### Lender loan workflow

Lender endpoints use the same lender credentials as merchant onboarding.

| Method and path | Behavior |
| --- | --- |
| `GET /lender/loan-terms` | Get the current lender's maximum principal and daily sales deduction rate. |
| `PUT /lender/loan-terms` | Set `maximumPrincipalCentavos` and `dailyDeductionBasisPoints`. For example, `2500000` and `1000` mean ₱25,000 and 10%. |
| `GET /lender/loan-applications` | List the lender's applications with optional `status`, `limit`, and `after` parameters. |
| `GET /lender/loan-applications/:id` | Review signup details, KYC, sales eligibility, current offer, and disbursement. |
| `GET /lender/loan-applications/:id/documents/:kind` | Download the `identity` or `businessPermit` document from a scoped application. |
| `POST /lender/loan-applications/:id/offer` | Send `principalCentavos` and `totalRepaymentCentavos`. An offer requires sales on seven distinct Philippine business dates and keeps the deduction rate in effect at offer time. |
| `POST /lender/loan-applications/:id/reject` | Reject a pending application. |
| `POST /lender/loan-applications/:id/disbursement` | Record an accepted loan's completed external disbursement using `method` (`bankTransfer`, `eWallet`, or `cash`) and `reference`. |

Approved, signed-in merchants submit applications as multipart requests to `POST /merchant/loan-applications`. Send `requestedPrincipalCentavos`, `homeAddress`, `birthdate` as `YYYY-MM-DD`, and `idType`, with `identity` and `businessPermit` documents (PDF, JPEG, or PNG, up to 2 MiB each). Merchants can list their applications with `GET /merchant/loan-applications` and accept an offer with `POST /merchant/loan-applications/:id/accept`. The lender reviews the submitted documents before deciding. One application or outstanding loan can be open per merchant at a time.

The sales and repayment tables provide the inputs for eligibility and loan balances. QR collection and recording repayments are separate flows. The disbursement endpoint records funds already sent by the lender.

### Lender portfolio

| Method and path | Behavior |
| --- | --- |
| `GET /lender/overview` | Summarize the authenticated lender’s merchant network, review queue, active loan balances, QR sales, repayments, and current terms. |
| `GET /lender/sales-and-repayments` | List lender-scoped merchant totals. Pass `nextAfter` as `after` for the next page. |
| `GET /lender/merchants/:id/activity` | List most recent QR payments and repayments for one merchant. Continue with `salesAfter` or `repaymentsAfter` from the corresponding response cursor. Activity dates use `Asia/Manila`. |

Portfolio totals are decimal strings in centavos so sums retain their precision. Individual payments and configured loan terms use integer centavos. The overview includes outstanding obligations once a disbursement has been recorded. Totals update from recorded sales and repayments, and the reported outstanding amount falls when a repayment is applied.

### Merchant wallet

Use the merchant access token for `GET /merchant/wallet/balance` and `GET /merchant/wallet/transactions`. The API derives the wallet account from the signed-in merchant. Balances and transaction amounts are integer centavos. For history, pass `limit` (1–100) and use `nextBeforeId` as `beforeId` for the next page.

For staging, set `JUNO_WALLET_FUNCTION_ARN` to the output of the Juno Wallet stack. Grant the Juno API role `lambda:InvokeFunction` on that ARN. The wallet Lambda owns its database connection.

For local development, run `npm run start:local` in the separate `juno-wallet` checkout. Set `NODE_ENV=development`, `JUNO_WALLET_LOCAL_PORT`, and `JUNO_WALLET_LOCAL_TOKEN` in the API environment. The port and token match the wallet server config. Database credentials stay with the wallet service. Wallet routes return 503 when no wallet service is configured or available.

These routes read wallet balances and history. Settlement will post credits when funded proceeds are available.

## Project setup

```bash
$ npm install
```

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
# Use a disposable MySQL server and a user that can create and drop a database.
$ TEST_DATABASE_URL=mysql://user:password@localhost:3306/mysql npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Observability

In production applications, observability is essential for understanding how your system behaves, detecting issues early, and maintaining reliable performance.

[NestJS Observe](https://observe.nestjs.com) automatically instruments your NestJS application, giving you deep visibility into your system with minimal setup:

- **Distributed tracing:** Follow requests across services and understand how they flow through your system.
- **Waterfall analysis:** Visualize request execution and identify slow operations, bottlenecks, and unexpected delays.
- **Performance analysis:** Analyze application performance in real time and quickly pinpoint areas that need optimization.
- **Metrics:** Track key application and infrastructure metrics to understand system health and performance trends.
- **Logging:** Centralize and correlate logs with traces and other telemetry to make debugging easier.
- **Error tracking:** Detect errors quickly and investigate their root causes with the surrounding context.
- **SLA monitoring:** Track service-level objectives and identify when your application is approaching or exceeding defined thresholds.
- **Alarms and alerts:** Set up alerts for critical errors, performance degradation, SLA violations, and other anomalies so your team can react quickly.

This project is already instrumented. To connect it, run this and approve the code it prints at [observe.nestjs.com/link](https://observe.nestjs.com/link) - signing up for free if you have no account:

```bash
$ npx @nestjs/observe link
```

It writes the app key and secret into `.env` and makes every `nest start` script (`start`, `start:dev`, `start:debug`) load it. In production, set `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` in the environment instead.

Or do it by hand: create an application and an API key at [observe.nestjs.com](https://observe.nestjs.com), and set the pair as `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` in the environment the app runs in.

The free plan needs no payment details and covers 300,000 events a month. You can also browse the [live demo](https://www.observe-demo.nestjs.com/dashboard) first - the whole dashboard over a busy service's data, with nothing to install.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Auto-instrument your application with [NestJS Observe](https://observe.nestjs.com). Distributed tracing, metrics, and logging made easy. Error tracking and performance monitoring for your NestJS applications.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
