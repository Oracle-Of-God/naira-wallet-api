import { ConfigService } from '@nestjs/config';
import { createHmac } from 'crypto';
import { PaystackService } from './paystack.service';

describe('PaystackService.isValidSignature', () => {
  const secret = 'sk_test_unit';
  const config = { getOrThrow: () => secret } as unknown as ConfigService;
  const service = new PaystackService(config);
  const body = Buffer.from('{"event":"charge.success"}');
  const sign = (b: Buffer) =>
    createHmac('sha512', secret).update(b).digest('hex');

  it('accepts a valid signature', () => {
    expect(service.isValidSignature(body, sign(body))).toBe(true);
  });

  it('rejects a tampered body', () => {
    const tampered = Buffer.from('{"event":"charge.success","x":1}');
    expect(service.isValidSignature(tampered, sign(body))).toBe(false);
  });

  it('rejects a missing signature', () => {
    expect(service.isValidSignature(body, undefined)).toBe(false);
  });

  it('rejects a signature of the wrong length', () => {
    expect(service.isValidSignature(body, 'abc')).toBe(false);
  });
});