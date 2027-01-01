import type { BillingCustomerContext } from "@/server/billing/subscription";
import { AppError } from "@/server/lib/errors";
import {
  aiEngineUsesOpenRouter,
  askOpenRouter,
  isOpenRouterTrackingEnabled,
} from "./tracking";
import { aiEngineUsesModelApi, type AiEngine } from "@/shared/ai-visibility";
import { modelSearch } from "@/server/features/ai-visibility/providers/dataforseo";
import { parseOpenRouterAnswer } from "./evidence";
import type { Answer } from "@/server/features/ai-visibility/providers/search";

/**
 * How a model batch asks its prompts: OpenRouter when that tracking is on, and
 * DataForSEO's model API otherwise. `loggedAs` names the one asked in logs.
 */
export async function modelAsk(
  customer: BillingCustomerContext,
  locationCode: number,
  engine: AiEngine,
) {
  if (aiEngineUsesOpenRouter(engine) && (await isOpenRouterTrackingEnabled()))
    return {
      loggedAs: "openrouter" as const,
      ask: async (
        prompt: string,
        // DataForSEO's retry budget; askOpenRouter retries on its own.
        _retryConcurrency: () => boolean,
      ): Promise<Answer> => ({
        status: "completed",
        // The same output budget as the DataForSEO model API calls.
        answer: parseOpenRouterAnswer(
          await askOpenRouter(engine, prompt, 4096),
        ),
      }),
    };
  if (!aiEngineUsesModelApi(engine))
    throw new AppError("INTERNAL_ERROR", engine + " has no model API batch");
  return {
    loggedAs: "dataforseo" as const,
    ask: await modelSearch(customer, locationCode, engine),
  };
}
