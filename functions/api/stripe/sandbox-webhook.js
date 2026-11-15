import { handleStripeWebhook } from "../../_lib/stripe-webhook.js";

export async function onRequestPost(context) {
  return handleStripeWebhook(context, "sandbox");
}
