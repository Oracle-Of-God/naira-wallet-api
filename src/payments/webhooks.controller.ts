import {
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { PaymentsService } from './payments.service';
import { PaystackService } from './paystack.service';

@Controller('webhooks')
export class WebhooksController {
  constructor(
    private readonly paystack: PaystackService,
    private readonly payments: PaymentsService,
  ) {}

  @Post('paystack')
  @HttpCode(200)
  async paystackWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-paystack-signature') signature?: string,
  ) {
    const raw = req.rawBody;
    if (!raw || !this.paystack.isValidSignature(raw, signature)) {
      throw new UnauthorizedException('Invalid signature');
    }

    const event = JSON.parse(raw.toString('utf8'));
    if (event.event === 'charge.success') {
      await this.payments.handleChargeSuccess(event.data);
    }
    return { received: true };
  }
}