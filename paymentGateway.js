const Razorpay = require("razorpay");
const { validatePaymentVerification } = require("razorpay/dist/utils/razorpay-utils");
const ExpressError = require("./utils/expressError");

function createGateway(env = process.env) {
  const { GATEWAY_API_KEY: key, GATEWAY_API_SECRET: secret } = env;
  if (!key || !secret) return null;

  const client = new Razorpay({ key_id: key, key_secret: secret });
  client.api.rq.defaults.timeout = 15000;
  return {
    key,
    createOrder: (options) => client.orders.create(options),
    getPayment: (id) => client.payments.fetch(id),
    async getPayments(orderId) {
      const response = await client.orders.fetchPayments(orderId);
      return response.items;
    },
    verify(orderId, paymentId, signature) {
      return validatePaymentVerification(
        { order_id: orderId, payment_id: paymentId },
        signature,
        secret,
      );
    },
  };
}

function requireGateway(gateway) {
  if (!gateway) throw new ExpressError(503, "Payments are temporarily unavailable.");
  return gateway;
}

module.exports = { createGateway, requireGateway };
