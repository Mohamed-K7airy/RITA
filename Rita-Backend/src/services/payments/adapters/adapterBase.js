export const REQUIRED_ADAPTER_METHODS = Object.freeze([
  "createCheckout",
  "verifyWebhook",
  "parseEvent",
  "cancel",
  "refund",
]);

export const assertValidPaymentAdapter = (adapter) => {
  if (!adapter || typeof adapter.name !== "string" || !adapter.name) {
    throw new Error("Payment adapter must declare a non-empty 'name'");
  }
  for (const method of REQUIRED_ADAPTER_METHODS) {
    if (typeof adapter[method] !== "function") {
      throw new Error(
        `Payment adapter '${adapter.name}' is missing required method '${method}'`,
      );
    }
  }
  return adapter;
};
