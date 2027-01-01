import {
  aiEngineUsesOpenRouter,
  isOpenRouterTrackingEnabled,
} from "./tracking";
import { hasDataforseoAccess } from "@/server/lib/provider-access";
import type { AiEngine } from "@/shared/ai-visibility";

/**
 * Whether this server can collect answers for the engines. OpenRouter tracking
 * covers the model engines; Google AI Overviews and AI Mode, and a server
 * without it, need DataForSEO. Pass `dataforseo` if it is already known.
 */
export async function hasAiCollectionAccess(
  engines: readonly AiEngine[],
  dataforseo?: boolean,
): Promise<boolean> {
  if (
    engines.every(aiEngineUsesOpenRouter) &&
    (await isOpenRouterTrackingEnabled())
  )
    return true;
  return dataforseo ?? hasDataforseoAccess();
}

export const RUN_NEEDS_PROVIDER_MESSAGE =
  "An operator must configure DATAFORSEO_API_KEY, or AI_TRACKING_PROVIDER=openrouter with OPENROUTER_API_KEY for ChatGPT, Gemini, Claude and Perplexity, before collection. Google AI Overviews and AI Mode always need DataForSEO. Your saved tracker remains available.";

export const SCHEDULE_NEEDS_PROVIDER_MESSAGE =
  "Configure DataForSEO, or OpenRouter tracking for the model engines, before enabling collection. Setup remains available.";

/** The cost estimate's notes about who collects and bills the answers. */
export async function collectionCostWarnings(engines: readonly AiEngine[]) {
  return [
    ...((await isOpenRouterTrackingEnabled())
      ? [
          "OpenRouter tracking is on: ChatGPT, Gemini, Claude and Perplexity are billed by OpenRouter at its model prices, not the DataForSEO prices estimated here.",
        ]
      : []),
    ...(!(await hasAiCollectionAccess(engines))
      ? [
          "No collection provider is configured on this server. Setup is available; collection needs an operator to add a DataForSEO key, or OpenRouter tracking for the model engines.",
        ]
      : []),
  ];
}
