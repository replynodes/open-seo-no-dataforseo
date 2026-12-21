import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import {
  getOptionalEnvValue,
  isEveryAppServerAuthMode,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";
import { aiEngineUsesModelApi, type AiEngine } from "@/shared/ai-visibility";

/**
 * Self-hosted AI Visibility tracking through OpenRouter instead of DataForSEO.
 * Turned on with AI_TRACKING_PROVIDER=openrouter plus OPENROUTER_API_KEY. The
 * four model engines are asked through OpenRouter's chat completions API with
 * web search. Google AI Overviews and AI Mode have no model to ask, so they
 * still need DataForSEO.
 */
export const OPENROUTER_TRACKING_ENGINES = [
  "chatgpt",
  "gemini",
  "claude",
  "perplexity",
] as const satisfies readonly AiEngine[];
export type OpenRouterTrackingEngine =
  (typeof OPENROUTER_TRACKING_ENGINES)[number];

export function aiEngineUsesOpenRouter(
  engine: AiEngine,
): engine is OpenRouterTrackingEngine {
  return (OPENROUTER_TRACKING_ENGINES as readonly string[]).includes(engine);
}

/**
 * Defaults are cheap models with web search. Override one engine with
 * OPENROUTER_TRACKING_MODEL_<ENGINE>, for example
 * OPENROUTER_TRACKING_MODEL_CHATGPT.
 */
const DEFAULT_MODELS: Record<OpenRouterTrackingEngine, string> = {
  chatgpt: "openai/gpt-5.4-mini",
  gemini: "google/gemini-3.8-flash",
  claude: "anthropic/claude-haiku-5.5",
  perplexity: "perplexity/sonar",
};
const DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";

/**
 * Only for self-hosts that hold their own key. Hosted billing settles
 * DataForSEO usage, and a gateway keeps the OpenRouter key out of reach.
 */
export async function isOpenRouterTrackingEnabled(): Promise<boolean> {
  if ((await getOptionalEnvValue("AI_TRACKING_PROVIDER")) !== "openrouter")
    return false;
  if ((await isHostedServerAuthMode()) || (await isEveryAppServerAuthMode()))
    return false;
  return Boolean(await getOptionalEnvValue("OPENROUTER_API_KEY"));
}

/**
 * Whether answers for an engine come from a model API call, not a scraper
 * task: always for Claude and Perplexity, and for the rest with OpenRouter
 * tracking on.
 */
export async function modelApiEnginePredicate() {
  const viaOpenRouter = await isOpenRouterTrackingEnabled();
  return (engine: AiEngine) =>
    aiEngineUsesModelApi(engine) ||
    (viaOpenRouter && aiEngineUsesOpenRouter(engine));
}

const annotationSchema = z.object({
  type: z.string().nullish(),
  url_citation: z
    .object({
      url: z.string(),
      title: z.string().nullish(),
    })
    .nullish(),
});
const completionSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullish(),
          annotations: z.array(annotationSchema).nullish(),
        }),
      }),
    )
    .min(1),
  // Perplexity models list their sources here, as plain URLs.
  citations: z.array(z.string()).nullish(),
});

export interface OpenRouterAnswer {
  markdown: string;
  /** Cited pages in order, as objects `parseOpenRouterAnswer` can read. */
  sources: { url: string; title: string | null }[];
}

/** Models that search the web on their own need no web plugin. */
function searchesNatively(model: string) {
  return (
    model.startsWith("perplexity/") ||
    model.includes("search-preview") ||
    model.endsWith(":online")
  );
}

const ATTEMPTS = 3;
const RETRY_DELAY_MS = 3_000;

/**
 * Asks one prompt of one engine through OpenRouter, with web search. A 429 or
 * a 5xx is asked again after a short pause, up to ATTEMPTS times.
 */
export async function askOpenRouter(
  engine: OpenRouterTrackingEngine,
  prompt: string,
  maxOutputTokens: number,
): Promise<OpenRouterAnswer> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await requestOpenRouter(engine, prompt, maxOutputTokens);
    } catch (cause) {
      const retryable =
        cause instanceof AppError && cause.code === "UPSTREAM_UNAVAILABLE";
      if (!retryable || attempt >= ATTEMPTS) throw cause;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }
}

async function requestOpenRouter(
  engine: OpenRouterTrackingEngine,
  prompt: string,
  maxOutputTokens: number,
): Promise<OpenRouterAnswer> {
  const apiKey = await getOptionalEnvValue("OPENROUTER_API_KEY");
  if (!apiKey)
    throw new Error(
      "Missing required environment variable: OPENROUTER_API_KEY",
    );
  const model =
    (await getOptionalEnvValue(
      `OPENROUTER_TRACKING_MODEL_${engine.toUpperCase()}`,
    )) ?? DEFAULT_MODELS[engine];
  const baseUrl =
    (await getOptionalEnvValue("OPENROUTER_BASE_URL")) ?? DEFAULT_BASE_URL;
  const response = await fetch(
    `${baseUrl.replace(/\/$/, "")}/chat/completions`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "X-Title": "OpenSEO",
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        max_tokens: maxOutputTokens,
        ...(searchesNatively(model) ? {} : { plugins: [{ id: "web" }] }),
      }),
    },
  );
  if (!response.ok) {
    // The body can echo the request, so only the status is logged.
    console.warn(
      `[ai-visibility] OpenRouter ${model} answered ${response.status}`,
    );
    if (response.status === 429 || response.status >= 500)
      throw new AppError("UPSTREAM_UNAVAILABLE");
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = completionSchema.safeParse(await response.json());
  if (!parsed.success) throw new AppError("INTERNAL_ERROR");
  const message = parsed.data.choices[0].message;
  const fromAnnotations = (message.annotations ?? []).flatMap((annotation) =>
    annotation.type === "url_citation" && annotation.url_citation
      ? [
          {
            url: annotation.url_citation.url,
            title: annotation.url_citation.title ?? null,
          },
        ]
      : [],
  );
  const fromCitations = (parsed.data.citations ?? []).map((url) => ({
    url,
    title: null,
  }));
  return {
    markdown: message.content ?? "",
    sources: [...fromAnnotations, ...fromCitations],
  };
}
