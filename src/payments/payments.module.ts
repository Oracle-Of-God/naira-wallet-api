import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AuthModule } from '../auth/auth.module';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PaystackService } from './paystack.service';
import { WebhooksController } from './webhooks.controller';

@Module({
  imports: [AuthModule, BullModule.registerQueue({ name: 'notifications' })],
  controllers: [PaymentsController, WebhooksController],
  providers: [PaymentsService, PaystackService],
})
export class PaymentsModule {}