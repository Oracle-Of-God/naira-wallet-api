import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { TransactionStatus, TransactionType } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { FundDto } from './dto/fund.dto';
import { PaystackService } from './paystack.service';

interface ChargeData {
  reference: string;
  amount: number;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly paystack: PaystackService,
  ) {}

  async initFunding(userId: string, dto: FundDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { wallet: true },
    });
    if (!user?.wallet) throw new NotFoundException('Wallet not found');

    const reference = `fund_${randomUUID()}`;
    const init = await this.paystack.initialize(
      user.email,
      dto.amount,
      reference,
    );

    await this.prisma.transaction.create({
      data: {
        reference,
        type: TransactionType.FUNDING,
        status: TransactionStatus.PENDING,
        amount: BigInt(dto.amount),
        toWalletId: user.wallet.id,
      },
    });

    return { reference, authorizationUrl: init.authorization_url };
  }

  async handleChargeSuccess(data: ChargeData) {
    const tx = await this.prisma.transaction.findUnique({
      where: { reference: data.reference },
    });
    if (!tx || tx.type !== TransactionType.FUNDING || !tx.toWalletId) return;

    if (tx.amount !== BigInt(data.amount)) {
      this.logger.warn(`Amount mismatch for ${tx.reference}`);
      return;
    }

    const walletId = tx.toWalletId;
    await this.prisma.$transaction(async (db) => {
      const claimed = await db.transaction.updateMany({
        where: { id: tx.id, status: TransactionStatus.PENDING },
        data: { status: TransactionStatus.SUCCESS },
      });
      if (claimed.count === 0) return;

      await db.wallet.update({
        where: { id: walletId },
        data: { balance: { increment: tx.amount } },
      });
    });
  }
}