const { createHmac } = require('crypto');

const [reference, amount] = process.argv.slice(2);
if (!reference || !amount) {
  console.error('usage: node --env-file=.env scripts/simulate-paystack-webhook.js <reference> <amountKobo>');
  process.exit(1);
}

const body = JSON.stringify({
  event: 'charge.success',
  data: { reference, amount: Number(amount), currency: 'NGN', status: 'success' },
});
const signature = createHmac('sha512', process.env.PAYSTACK_SECRET_KEY)
  .update(body)
  .digest('hex');

fetch(`http://localhost:${process.env.PORT ?? 3000}/webhooks/paystack`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-paystack-signature': signature,
  },
  body,
}).then(async (r) => console.log(r.status, await r.text()));