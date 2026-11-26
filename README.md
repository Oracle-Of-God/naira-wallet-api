# Naira Wallet API

[![CI](https://github.com/Oracle-Of-God/naira-wallet-api/actions/workflows/ci.yml/badge.svg)](https://github.com/Oracle-Of-God/naira-wallet-api/actions/workflows/ci.yml)

A wallet backend built with NestJS, PostgreSQL and Redis. Users hold Naira balances, send money to each other, and fund their wallets through Paystack.

**Live API docs:** https://naira-wallet-api-production.up.railway.app/docs

## Features

- JWT authentication (register, login)
- Wallet per user, balances stored as integer kobo
- Wallet-to-wallet transfers that are atomic and idempotent
- Wallet funding through Paystack, credited only from a signed webhook
- Background notifications with BullMQ and Redis
- OpenAPI documentation with Swagger
- Unit and end-to-end tests, run in GitHub Actions
- Dockerfile, deployed on Railway

## Stack

NestJS, TypeScript, Prisma, PostgreSQL 16, Redis 7, BullMQ, Docker, Jest, Supertest, GitHub Actions

## Design decisions

**Money is stored in kobo as BigInt.** No floating point anywhere. Amounts are returned as strings in JSON so large values are never rounded.

**Transfers cannot overspend.** The debit is a single conditional update (`balance >= amount`) inside a database transaction. Ten parallel transfers against a balance that covers only three result in exactly three successes. This is covered by an e2e test.

**Transfers are idempotent.** Every transfer carries a client-supplied `reference`, which is unique in the database. Sending the same request twice returns the original result and moves money once. Reusing a reference with different details is rejected.

**Funding is credited from the webhook, never from the client.** `POST /payments/fund` creates a pending transaction and returns a Paystack checkout URL. The wallet is credited only when Paystack calls `/webhooks/paystack`. The webhook:

- verifies the HMAC-SHA512 signature over the raw request body (timing-safe comparison)
- checks the paid amount against the pending transaction
- claims the transaction with a conditional `PENDING -> SUCCESS` update, so duplicate or parallel deliveries credit once

**Side effects run after commit.** The notification job is queued only after the database transaction commits, with retries and exponential backoff. A failed job can never roll back or double-apply a credit.

## API overview

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/auth/register` | No | Create a user and wallet, returns a token |
| POST | `/auth/login` | No | Returns a token |
| GET | `/wallet` | Yes | Current wallet and balance |
| POST | `/wallet/transfer` | Yes | Send money to another user by email |
| POST | `/payments/fund` | Yes | Start a Paystack funding session |
| POST | `/webhooks/paystack` | Signature | Paystack event receiver |
| GET | `/health` | No | Service and database status |

Full request and response schemas are in the Swagger docs at `/docs`.

### Example: transfer

```json
POST /wallet/transfer
{
  "toEmail": "friend@example.com",
  "amount": 50000,
  "reference": "txn-2026-0001"
}
```

`amount` is in kobo (50000 = ₦500).

## Running locally

Requirements: Node 24, Docker.

```bash
git clone https://github.com/Oracle-Of-God/naira-wallet-api.git
cd naira-wallet-api
npm install
cp .env.example .env        # fill in the values
docker compose up -d        # PostgreSQL and Redis
npx prisma migrate dev
npm run start:dev
```

The API runs on `http://localhost:3000` and the docs on `/docs`.

### Environment variables

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Secret used to sign tokens |
| `PAYSTACK_SECRET_KEY` | Paystack secret key (use a test key) |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | Redis connection |
| `PORT` | HTTP port, defaults to 3000 |

### Testing the webhook locally

Paystack can't reach localhost, so a script signs and sends a fake `charge.success` event:

```bash
node --env-file=.env scripts/simulate-paystack-webhook.js <reference> <amountKobo>
```

## Tests

```bash
npm test            # unit tests
npm run test:e2e    # e2e tests, needs PostgreSQL and Redis running
```

The e2e suite runs against a separate `naira_wallet_test` database and refuses to run against any other. It covers auth, transfers, idempotency, concurrent overspend attempts, and webhook handling (bad signature, duplicate delivery, parallel delivery, amount mismatch).

## Docker

```bash
docker build -t naira-wallet-api .
```

The container applies pending migrations on start, then runs the compiled app.

## License

MIT