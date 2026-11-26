import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  Transaction,
  TransactionStatus,
  TransactionType,
  Wallet,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { TransferDto } from './dto/transfer.dto';

@Injectable()
export class WalletService {
  constructor(private readonly prisma: PrismaService) {}

  async getWallet(userId: string) {
    const wallet = await this.findWallet(userId);
    return {
      id: wallet.id,
      balance: wallet.balance.toString(),
      currency: wallet.currency,
    };
  }

  async transfer(userId: string, dto: TransferDto) {
    const amount = BigInt(dto.amount);
    const reference = dto.reference ?? `trf_${randomUUID()}`;

    const from = await this.findWallet(userId);
    const recipient = await this.prisma.user.findUnique({
      where: { email: dto.toEmail.toLowerCase() },
      include: { wallet: true },
    });
    if (!recipient?.wallet) throw new NotFoundException('Recipient not found');
    const to = recipient.wallet;
    if (to.id === from.id) {
      throw new BadRequestException('Cannot transfer to yourself');
    }

    const existing = await this.prisma.transaction.findUnique({
      where: { reference },
    });
    if (existing) return this.replay(existing, from.id);

    try {
      const created = await this.prisma.$transaction(async (db) => {
        const debited = await db.wallet.updateMany({
          where: { id: from.id, balance: { gte: amount } },
          data: { balance: { decrement: amount } },
        });
        if (debited.count === 0) {
          throw new BadRequestException('Insufficient balance');
        }

        await db.wallet.update({
          where: { id: to.id },
          data: { balance: { increment: amount } },
        });

        return db.transaction.create({
          data: {
            reference,
            type: TransactionType.TRANSFER,
            status: TransactionStatus.SUCCESS,
            amount,
            fromWalletId: from.id,
            toWalletId: to.id,
          },
        });
      });
      return this.view(created);
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const dup = await this.prisma.transaction.findUnique({
          where: { reference },
        });
        if (dup) return this.replay(dup, from.id);
      }
      throw err;
    }
  }

  async transactions(userId: string) {
    const wallet = await this.findWallet(userId);
    const rows = await this.prisma.transaction.findMany({
      where: { OR: [{ fromWalletId: wallet.id }, { toWalletId: wallet.id }] },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map((t) => ({
      ...this.view(t),
      direction: t.fromWalletId === wallet.id ? 'OUT' : 'IN',
    }));
  }

  private async findWallet(userId: string): Promise<Wallet> {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new NotFoundException('Wallet not found');
    return wallet;
  }

  private replay(existing: Transaction, fromWalletId: string) {
    if (existing.fromWalletId !== fromWalletId) {
      throw new ConflictException('Reference already used');
    }
    return this.view(existing);
  }

  private view(t: Transaction) {
    return {
      id: t.id,
      reference: t.reference,
      type: t.type,
      status: t.status,
      amount: t.amount.toString(),
      createdAt: t.createdAt,
    };
  }
}