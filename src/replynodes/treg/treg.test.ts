import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/lib/runtime-env", () => ({
  // No DataForSEO key, only a treg key: calls go through treg.
  getOptionalEnvValue: vi.fn(async (name: string) =>
    name === "TREG_API_TOKEN" ? "treg-key" : undefined,
  ),
  getRequiredEnvValue: vi.fn(),
}));

import { postAiTrackingTasks } from "@/server/lib/dataforseo/ai-tracking";
import { fetchKeywordSuggestions } from "@/server/lib/dataforseo/labs";
import { fetchLighthouseResult } from "@/server/lib/dataforseo/lighthouse";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DataForSEO cost through treg", () => {
  // treg leaves `cost` out of the response body and reports its own charge in
  // a header, so the keyword data must not be thrown away for lacking it.
  it.each([
    ["the charge header", { "X-Treg-Cost-Micro": "12120" }, 0.01212],
    ["no charge header", {}, 0],
  ])("keeps results without a cost, given %s", async (_, headers, costUsd) => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockImplementation(async () =>
        Response.json(
          {
            status_code: 20000,
            tasks: [
              {
                status_code: 20000,
                result_count: 1,
                path: ["v3", "dataforseo_labs", "google"],
                result: [{ items: [{ keyword: "company enrichment api" }] }],
              },
            ],
          },
          { headers },
        ),
      ),
    );

    const response = await fetchKeywordSuggestions({
      keyword: "company enrichment api",
      locationCode: 2840,
      languageCode: "en",
      limit: 75,
    });

    expect(response.data).toEqual([{ keyword: "company enrichment api" }]);
    expect(response.billing.costUsd).toBeCloseTo(costUsd);
  });

  // Lighthouse reads its own response body, apart from every other call.
  it("keeps a Lighthouse result without a cost", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockImplementation(async () =>
        Response.json(
          {
            status_code: 20000,
            tasks: [
              {
                status_code: 20000,
                path: ["v3", "on_page", "lighthouse", "live", "json"],
                result: [
                  {
                    requestedUrl: "https://example.com/",
                    finalUrl: "https://example.com/",
                    categories: { performance: { score: 0.9, auditRefs: [] } },
                    audits: {},
                  },
                ],
              },
            ],
          },
          { headers: { "X-Treg-Cost-Micro": "4250" } },
        ),
      ),
    );

    const response = await fetchLighthouseResult({
      url: "https://example.com/",
      strategy: "mobile",
    });

    expect(response.data.scores.performance).toBe(90);
    expect(response.billing.costUsd).toBeCloseTo(0.00425);
  });

  // The batch is paid as one call, so resending a rejected prompt would pay
  // for it twice.
  it("counts a rejected prompt of a paid batch as charged", async () => {
    const path = ["v3", "ai_optimization", "chat_gpt", "llm_scraper"];
    vi.stubGlobal("fetch", async () =>
      Response.json(
        {
          status_code: 20000,
          tasks: [
            { id: "1", status_code: 20100, path, data: { tag: "accepted" } },
            { status_code: 50000, path, data: { tag: "rejected" } },
          ],
        },
        { headers: { "X-Treg-Cost-Micro": "2400" } },
      ),
    );
    const onUpstreamFailure = vi.fn();

    const response = await postAiTrackingTasks({
      engine: "chatgpt",
      locationCode: 2840,
      languageCode: "en",
      tasks: [
        { tag: "accepted", prompt: "Which SEO tools?" },
        { tag: "rejected", prompt: "Best rank tracker?" },
      ],
      onUpstreamFailure,
    });

    expect(onUpstreamFailure).toHaveBeenCalledWith("rejected", 50000, true);
    expect(response.billing.costUsd).toBeCloseTo(0.0024);
  });
});
