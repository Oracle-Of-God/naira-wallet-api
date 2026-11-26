import { BadGatewayException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';

interface InitializeResponse {
  status: boolean;
  message: string;
  data?: { authorization_url: string; access_code: string; reference: string };
}

@Injectable()
export class PaystackService {
  private readonly secret: string;

  constructor(config: ConfigService) {
    this.secret = config.getOrThrow<string>('PAYSTACK_SECRET_KEY');
  }

  async initialize(email: string, amount: number, reference: string) {
    const res = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, amount, reference }),
    });
    const body = (await res.json()) as InitializeResponse;
    if (!res.ok || !body.status || !body.data) {
      throw new BadGatewayException(body.message ?? 'Paystack error');
    }
    return body.data;
  }

  isValidSignature(rawBody: Buffer, signature?: string): boolean {
    if (!signature) return false;
    const expected = createHmac('sha512', this.secret)
      .update(rawBody)
      .digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}