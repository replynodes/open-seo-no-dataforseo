import {
  aiEngineUsesOpenRouter,
  isOpenRouterTrackingEnabled,
} from "@/server/lib/openrouter-tracking";
import { hasDataforseoAccess } from "@/server/lib/provider-access";
import type { AiEngine } from "@/shared/ai-visibility";

/**
 * Whether this server can collect answers for the engines. OpenRouter tracking
 * covers the model engines; Google AI Overviews and AI Mode, and a server
 * without it, need DataForSEO.
 */
export async function hasAiCollectionAccess(
  engines: readonly AiEngine[],
): Promise<boolean> {
  if (
    engines.every(aiEngineUsesOpenRouter) &&
    (await isOpenRouterTrackingEnabled())
  )
    return true;
  return hasDataforseoAccess();
}
