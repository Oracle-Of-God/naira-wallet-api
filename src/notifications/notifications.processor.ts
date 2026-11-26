import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';

interface WalletCreditedJob {
  reference: string;
  walletId: string;
  amount: string;
}

@Processor('notifications')
export class NotificationsProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationsProcessor.name);

  async process(job: Job<WalletCreditedJob>) {
    this.logger.log(
      `wallet credited: ${job.data.amount} kobo (${job.data.reference})`,
    );
  }
}