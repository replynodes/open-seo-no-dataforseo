import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/lib/runtime-env", () => ({
  // No DataForSEO key, only a treg key: calls go through treg.
  getOptionalEnvValue: vi.fn(async (name: string) =>
    name === "TREG_API_TOKEN" ? "treg-key" : undefined,
  ),
  getRequiredEnvValue: vi.fn(),
}));

import { fetchBacklinksSummary } from "@/server/lib/dataforseo/backlinks";
import { dataforseoGet, dataforseoPost } from "@/server/lib/dataforseo/core";
import { fetchKeywordSuggestions } from "@/server/lib/dataforseo/labs";
import { fetchLighthouseResult } from "@/server/lib/dataforseo/lighthouse";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DataForSEO through treg", () => {
  it("sends DataForSEO calls to treg's DataForSEO path", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        Response.json({ status_code: 20000, tasks: [] }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await dataforseoPost("/v3/backlinks/summary/live", [{ target: "a.com" }]);
    await dataforseoGet("/v3/serp/google/organic/task_get/advanced/abc");

    const [postUrl, postInit] = fetchMock.mock.calls[0];
    expect(postUrl).toBe(
      "https://treg.to/call/dataforseo/backlinks/summary/live",
    );
    expect(postInit?.body).toBe('[{"target":"a.com"}]');
    expect(new Headers(postInit?.headers).get("X-Treg-Token")).toBe("treg-key");
    expect(fetchMock.mock.calls[1][0]).toBe(
      "https://treg.to/call/dataforseo/serp/google/organic/task_get/advanced/abc",
    );
  });

  it("returns backlinks and the USD charge when only treg's header gives the cost", async () => {
    const path = ["v3", "backlinks", "summary", "live"];
    const summary = { backlinks: 37 };
    const task = { status_code: 20000, path, result: [summary] };
    vi.stubGlobal("fetch", async () =>
      Response.json(
        { status_code: 20000, tasks: [task] },
        { headers: { "X-Treg-Cost-Micro": "12120" } },
      ),
    );

    await expect(
      fetchBacklinksSummary({ target: "example.com" }),
    ).resolves.toEqual({
      data: summary,
      billing: { path, costUsd: 0.01212 },
    });
  });

  it("blames the treg balance only for a 402 treg made itself", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async () =>
        Response.json(
          { error: "insufficient_balance" },
          { status: 402, headers: { "X-Treg-Error": "1" } },
        ),
      )
      // No X-Treg-Error: DataForSEO's own 402, relayed.
      .mockImplementationOnce(async () =>
        Response.json({ status_code: 40200 }, { status: 402 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      dataforseoPost("/v3/backlinks/summary/live", []),
    ).rejects.toThrow("Your treg balance is empty");
    await expect(
      dataforseoPost("/v3/backlinks/summary/live", []),
    ).rejects.toThrow("DataForSEO HTTP 402");
  });

  it("names TREG_API_TOKEN when treg refuses the token", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockImplementation(async () => {
        const response = Response.json(
          { error: "unauthorized" },
          { status: 401, headers: { "X-Treg-Error": "1" } },
        );
        // The Docker edition's runtime can't clone a fetched response.
        response.clone = () => {
          throw new TypeError(
            "Cannot clone a streaming response before consumption",
          );
        };
        return response;
      }),
    );

    await expect(
      dataforseoPost("/v3/backlinks/summary/live", []),
    ).rejects.toThrow("treg refused TREG_API_TOKEN");
  });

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
});
