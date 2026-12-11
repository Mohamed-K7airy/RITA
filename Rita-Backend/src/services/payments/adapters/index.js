import env from "../../../config/env.js";
import { assertValidPaymentAdapter } from "./adapterBase.js";
import adapterManual from "./adapterManual.js";
import adapterPaymob from "./adapterPaymob.js";
import { fail } from "../../../utils/fail.js";

const registry = new Map([
  [adapterPaymob.name, adapterPaymob],
  [adapterManual.name, adapterManual],
]);

export const registerPaymentAdapter = (adapter) => {
  assertValidPaymentAdapter(adapter);
  registry.set(adapter.name, adapter);
};

export const getDefaultPaymentProvider = () => {
  if (env.PAYMENT_DEFAULT_PROVIDER) return env.PAYMENT_DEFAULT_PROVIDER;
  return env.PAYMOB_SECRET_KEY ? "paymob" : "manual";
};

export const getPaymentAdapter = (provider = getDefaultPaymentProvider()) => {
  const adapter = registry.get(String(provider));
  if (!adapter) {
    throw fail(`Unsupported payment provider '${provider}'`, 400);
  }
  return adapter;
};

export const listPaymentProviders = () => Array.from(registry.keys());
