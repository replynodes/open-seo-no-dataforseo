import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AiVisibilityRepository as repo } from "@/server/features/ai-visibility/repositories/AiVisibilityRepository";
import { collectAiLiveBatch } from "@/server/features/ai-visibility/services/aiVisibilityCollection";
import {
  configuration,
  customer,
} from "@/server/features/ai-visibility/services/aiVisibilityTestFixtures";

const { testDb, dataforseo } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return {
    testDb: await createAiVisibilityTestDb(),
    dataforseo: { llmResponse: vi.fn() },
  };
});
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("cloudflare:workflows", () => ({
  NonRetryableError: class extends Error {},
}));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async (name: string) =>
    ({ AI_TRACKING_PROVIDER: "openrouter", OPENROUTER_API_KEY: "key" })[name],
  isEveryAppServerAuthMode: async () => false,
  isHostedServerAuthMode: async () => false,
}));
vi.mock("@/server/lib/dataforseo", () => ({
  MAX_TASKS_PER_POST: 100,
  createDataforseoClient: () => ({
    aiSearch: { llmResponse: dataforseo.llmResponse },
  }),
}));

const requestSchema = z.object({
  messages: z.array(z.object({ content: z.string() })),
  plugins: z.array(z.object({ id: z.string() })).optional(),
});
const requestBody = (init: { body: string }) =>
  requestSchema.parse(JSON.parse(init.body));

const runId = "run";
const market = { locationCode: 2840, languageCode: "en" };

beforeEach(async () => {
  await testDb.seedProject();
  const rows = configuration({
    engines: ["chatgpt"],
    prompts: [{ text: "Which SEO tools?" }, { text: "Best rank tracker?" }],
  });
  await repo.saveConfiguration(rows);
  await repo.createRun(
    {
      id: runId,
      trackerId: rows.tracker.id,
      projectId: "project",
      trigger: "manual",
      status: "running",
      ...market,
      createdAt: "2026-09-05T12:00:00.000Z",
    },
    rows.prompts.map((prompt, index) => ({
      id: `answer-${index}`,
      runId,
      promptId: prompt.id,
      engine: "chatgpt",
      branded: false,
    })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("OpenRouter answer collection", () => {
  it("asks OpenRouter with web search and never DataForSEO", async () => {
    const fetchMock = vi.fn(async (_url: string, init: { body: string }) => {
      if (requestBody(init).messages[0].content === "Best rank tracker?")
        return new Response("{}", { status: 400 });
      return Response.json({
        choices: [
          {
            message: {
              content: "Try OpenSEO.",
              annotations: [
                {
                  type: "url_citation",
                  url_citation: {
                    url: "https://openseo.so/",
                    title: "OpenSEO",
                  },
                },
              ],
            },
          },
        ],
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const warn = vi.spyOn(console, "warn");

    await collectAiLiveBatch((_, run) => run(), runId, customer, market, {
      engine: "chatgpt",
      tasks: [{ tag: "answer-0" }, { tag: "answer-1" }],
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(requestBody(init).plugins).toEqual([{ id: "web" }]);
    expect(dataforseo.llmResponse).not.toHaveBeenCalled();
    expect(await repo.getObservation("answer-0")).toMatchObject({
      status: "completed",
      answerMarkdown: "Try OpenSEO.",
    });
    expect((await repo.getEvidence(["answer-0"])).sources).toMatchObject([
      { url: "https://openseo.so/", domain: "openseo.so" },
    ]);
    expect(warn).toHaveBeenCalledWith(
      "openrouter.ai-visibility.answer-failed",
      expect.objectContaining({ provider: "openrouter" }),
    );
    expect(await repo.getObservation("answer-1")).toMatchObject({
      status: "failed",
      error: "INTERNAL_ERROR",
    });
  });
});
