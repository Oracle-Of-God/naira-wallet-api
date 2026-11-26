import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TransactionStatus, TransactionType } from '@prisma/client';
import { createHmac, randomUUID } from 'crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

interface TestUser {
  id: string;
  email: string;
  token: string;
}

describe('wallet api (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes('naira_wallet_test')) {
      throw new Error('refusing to run against a non-test database');
    }
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await prisma.transaction.deleteMany();
    await prisma.wallet.deleteMany();
    await prisma.user.deleteMany();
  });

  const server = () => app.getHttpServer();

  async function createUser(name: string, balance = 0): Promise<TestUser> {
    const email = `${name}-${randomUUID().slice(0, 8)}@test.com`;
    const res = await request(server())
      .post('/auth/register')
      .send({ fullName: name, email, password: 'Password123' })
      .expect(201);
    if (balance > 0) {
      await prisma.wallet.update({
        where: { userId: res.body.user.id },
        data: { balance: BigInt(balance) },
      });
    }
    return { id: res.body.user.id, email, token: res.body.accessToken };
  }

  async function balanceOf(userId: string) {
    const wallet = await prisma.wallet.findUniqueOrThrow({ where: { userId } });
    return Number(wallet.balance);
  }

  const transfer = (
    from: TestUser,
    to: TestUser,
    amount: number,
    reference?: string,
  ) =>
    request(server())
      .post('/wallet/transfer')
      .set('Authorization', `Bearer ${from.token}`)
      .send({ toEmail: to.email, amount, reference });

  describe('auth', () => {
    it('creates a zero-balance wallet and rejects duplicate emails', async () => {
      const alice = await createUser('alice');
      expect(await balanceOf(alice.id)).toBe(0);
      await request(server())
        .post('/auth/register')
        .send({ fullName: 'alice', email: alice.email, password: 'Password123' })
        .expect(409);
    });

    it('requires a token for wallet routes', async () => {
      await request(server()).get('/wallet').expect(401);
    });
  });

  describe('transfers', () => {
    it('moves money between wallets', async () => {
      const alice = await createUser('alice', 1_000_000);
      const bob = await createUser('bob');
      await transfer(alice, bob, 250_000).expect(201);
      expect(await balanceOf(alice.id)).toBe(750_000);
      expect(await balanceOf(bob.id)).toBe(250_000);
    });

    it('replays a repeated reference without moving money twice', async () => {
      const alice = await createUser('alice', 1_000_000);
      const bob = await createUser('bob');
      const first = await transfer(alice, bob, 250_000, 'ref-1').expect(201);
      const second = await transfer(alice, bob, 250_000, 'ref-1').expect(201);
      expect(second.body.id).toBe(first.body.id);
      expect(await balanceOf(alice.id)).toBe(750_000);
      expect(await balanceOf(bob.id)).toBe(250_000);
    });

    it('rejects a reference already used by another sender', async () => {
      const alice = await createUser('alice', 1_000_000);
      const bob = await createUser('bob', 1_000_000);
      await transfer(alice, bob, 100_000, 'shared-ref').expect(201);
      await transfer(bob, alice, 100_000, 'shared-ref').expect(409);
    });

    it('rejects overdrafts and leaves balances untouched', async () => {
      const alice = await createUser('alice', 100_000);
      const bob = await createUser('bob');
      await transfer(alice, bob, 500_000).expect(400);
      expect(await balanceOf(alice.id)).toBe(100_000);
      expect(await balanceOf(bob.id)).toBe(0);
    });

    it('rejects transfers to yourself', async () => {
      const alice = await createUser('alice', 1_000_000);
      await transfer(alice, alice, 100_000).expect(400);
    });

    it('never overspends under parallel transfers', async () => {
      const alice = await createUser('alice', 1_000_000);
      const bob = await createUser('bob');
      const results = await Promise.all(
        Array.from({ length: 10 }, () => transfer(alice, bob, 300_000)),
      );
      const statuses = results.map((r) => r.status);
      expect(statuses.filter((s) => s === 201)).toHaveLength(3);
      expect(statuses.filter((s) => s === 400)).toHaveLength(7);
      expect(await balanceOf(alice.id)).toBe(100_000);
      expect(await balanceOf(bob.id)).toBe(900_000);
    });

    it('applies one debit when the same reference arrives in parallel', async () => {
      const alice = await createUser('alice', 1_000_000);
      const bob = await createUser('bob');
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          transfer(alice, bob, 400_000, 'dup-ref'),
        ),
      );
      expect(results.every((r) => r.status === 201)).toBe(true);
      expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
      expect(await balanceOf(alice.id)).toBe(600_000);
      expect(await balanceOf(bob.id)).toBe(400_000);
    });
  });

  describe('paystack webhook', () => {
    const secret = () => process.env.PAYSTACK_SECRET_KEY as string;

    async function pendingFunding(user: TestUser, amount: number) {
      const wallet = await prisma.wallet.findUniqueOrThrow({
        where: { userId: user.id },
      });
      const reference = `fund_${randomUUID()}`;
      await prisma.transaction.create({
        data: {
          reference,
          type: TransactionType.FUNDING,
          status: TransactionStatus.PENDING,
          amount: BigInt(amount),
          toWalletId: wallet.id,
        },
      });
      return reference;
    }

    const send = (payload: object, signingKey = secret()) => {
      const body = JSON.stringify(payload);
      const signature = createHmac('sha512', signingKey)
        .update(body)
        .digest('hex');
      return request(server())
        .post('/webhooks/paystack')
        .set('Content-Type', 'application/json')
        .set('x-paystack-signature', signature)
        .send(body);
    };

    const charge = (reference: string, amount: number) => ({
      event: 'charge.success',
      data: { reference, amount },
    });

    it('rejects a bad signature', async () => {
      const alice = await createUser('alice');
      const ref = await pendingFunding(alice, 500_000);
      await send(charge(ref, 500_000), 'wrong-secret').expect(401);
      expect(await balanceOf(alice.id)).toBe(0);
    });

    it('credits the wallet once even if the event is delivered twice', async () => {
      const alice = await createUser('alice');
      const ref = await pendingFunding(alice, 500_000);
      await send(charge(ref, 500_000)).expect(200);
      await send(charge(ref, 500_000)).expect(200);
      expect(await balanceOf(alice.id)).toBe(500_000);
      const tx = await prisma.transaction.findUniqueOrThrow({
        where: { reference: ref },
      });
      expect(tx.status).toBe(TransactionStatus.SUCCESS);
    });

    it('credits once when duplicate events arrive in parallel', async () => {
      const alice = await createUser('alice');
      const ref = await pendingFunding(alice, 500_000);
      await Promise.all(
        Array.from({ length: 5 }, () => send(charge(ref, 500_000))),
      );
      expect(await balanceOf(alice.id)).toBe(500_000);
    });

    it('ignores an event whose amount does not match', async () => {
      const alice = await createUser('alice');
      const ref = await pendingFunding(alice, 500_000);
      await send(charge(ref, 100)).expect(200);
      expect(await balanceOf(alice.id)).toBe(0);
      const tx = await prisma.transaction.findUniqueOrThrow({
        where: { reference: ref },
      });
      expect(tx.status).toBe(TransactionStatus.PENDING);
    });
  });
});