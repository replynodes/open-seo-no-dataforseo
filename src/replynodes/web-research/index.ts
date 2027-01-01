import type { BillingCustomerContext } from "@/server/billing/subscription";
import { isReplynodesEnabled } from "./client";

/**
 * A web research tool that runs on ReplyNodes when REPLYNODES_API_KEY is set
 * (self-hosted only), and on Context otherwise. Our result has to fit
 * Context's, which is what the tool's callers read.
 */
export function onReplynodes<Input, Result>(
  context: (customer: BillingCustomerContext, input: Input) => Promise<Result>,
  replynodes: (input: Input) => Promise<NoInfer<Result>>,
) {
  return async (customer: BillingCustomerContext, input: Input) =>
    (await isReplynodesEnabled())
      ? replynodes(input)
      : context(customer, input);
}
