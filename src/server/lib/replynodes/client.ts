import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import {
  getOptionalEnvValue,
  isEveryAppServerAuthMode,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";

// Every call OpenSEO makes to the ReplyNodes API goes through this module.
// ReplyNodes is an optional replacement for Context.dev on the web research
// tools (search, scrape, map, crawl, brand). See docs/REPLYNODES_WEB_RESEARCH.md.

const DEFAULT_BASE_URL = "https://api.replynodes.com";

const MESSAGES = {
  unavailable: "Web tools are temporarily unavailable. Try again later.",
  busy: "Web research is busy right now. Retry in a few seconds.",
  timeout:
    "The request timed out before the results loaded. Retry, or narrow the request.",
  notFound: "Nothing was found for that request.",
  rejected: "The request was rejected. Check the URL or domain and try again.",
} as const;

const envelopeSchema = z.object({
  data: z.unknown(),
  meta: z.object({ request_id: z.string().optional() }).nullish(),
});

/**
 * Whether the web research tools run on ReplyNodes: REPLYNODES_API_KEY is set
 * on a self-hosted deployment. Hosted and Every App deployments keep their own
 * providers.
 */
export async function isReplynodesEnabled(): Promise<boolean> {
  if (!(await getOptionalEnvValue("REPLYNODES_API_KEY"))) return false;
  return !(
    (await isHostedServerAuthMode()) || (await isEveryAppServerAuthMode())
  );
}

function errorFor(status: number, path: string): AppError {
  if (status === 429) return new AppError("RATE_LIMITED", MESSAGES.busy);
  if (status === 404) return new AppError("NOT_FOUND", MESSAGES.notFound);
  if (status === 400 || status === 422) {
    return new AppError("VALIDATION_ERROR", MESSAGES.rejected);
  }
  if (status === 408 || status === 504) {
    return new AppError("UPSTREAM_UNAVAILABLE", MESSAGES.timeout);
  }
  // 401/402/403 are the operator's key or balance, and 5xx an outage:
  // nothing the caller can fix, so the log line is for the operator.
  console.error("[replynodes] request failed", { path, status });
  return new AppError("UPSTREAM_UNAVAILABLE", MESSAGES.unavailable);
}

/**
 * One GET to ReplyNodes, returning the envelope's `data`. Never retried.
 * Throws an AppError with copy that doesn't name the provider.
 */
export async function replynodesGet(
  path: string,
  query: Record<string, string | undefined>,
  timeoutMs = 45_000,
): Promise<unknown> {
  const apiKey = await getOptionalEnvValue("REPLYNODES_API_KEY");
  if (!apiKey) throw new AppError("UPSTREAM_UNAVAILABLE", MESSAGES.unavailable);
  const base =
    (await getOptionalEnvValue("REPLYNODES_API_URL")) ?? DEFAULT_BASE_URL;
  const url = new URL(path, base);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(key, value);
  }
  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        authorization: `Bearer ${apiKey}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new AppError("UPSTREAM_UNAVAILABLE", MESSAGES.timeout);
    }
    console.error("[replynodes] request failed", { path });
    throw new AppError("UPSTREAM_UNAVAILABLE", MESSAGES.unavailable);
  }
  if (!response.ok) throw errorFor(response.status, path);
  const parsed = envelopeSchema.safeParse(
    await response.json().catch(() => null),
  );
  if (!parsed.success) {
    console.error("[replynodes] invalid response envelope", { path });
    throw new AppError("INTERNAL_ERROR", MESSAGES.unavailable);
  }
  return parsed.data.data;
}

export function parseReplynodes<T extends z.ZodType>(
  path: string,
  schema: T,
  data: unknown,
): z.infer<T> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    console.error("[replynodes] invalid response shape", {
      path,
      issues: parsed.error.issues.slice(0, 5).map((issue) => ({
        path: issue.path.join("."),
        code: issue.code,
      })),
    });
    throw new AppError("INTERNAL_ERROR", MESSAGES.unavailable);
  }
  return parsed.data;
}
