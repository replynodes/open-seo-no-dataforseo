import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KeywordResearchService } from "@/server/features/keywords/services/KeywordResearchService";
import type { SavedKeywordRow } from "@/types/keywords";
import { ContentCalendarService } from "./ContentCalendarService";

vi.mock("../../../../../content/calendar.json", () => ({
  default: {
    domain: "acme.test",
    postUrl: "https://acme.test/blog/{slug}/",
    timeZone: "Asia/Ho_Chi_Minh",
    posts: [
      { date: "2026-12-24", slug: "mcp-vs-cli", title: "MCP or a CLI?" },
      {
        date: "2026-12-26",
        slug: "bright-data-alternatives",
        title: "Alternatives",
      },
      {
        date: "2026-12-30",
        slug: "llm-grounding",
        title: "LLM grounding",
        status: "planned",
      },
    ],
  },
}));
vi.mock("@/server/features/keywords/services/KeywordResearchService", () => ({
  KeywordResearchService: { exportSavedKeywords: vi.fn() },
}));

function savedKeyword(
  keyword: string,
  searchVolume: number | null,
  keywordDifficulty: number | null,
): SavedKeywordRow {
  return {
    id: keyword,
    projectId: "p1",
    keyword,
    locationCode: 2840,
    languageCode: "en",
    createdAt: "2026-12-01T00:00:00Z",
    searchVolume,
    cpc: null,
    competition: null,
    keywordDifficulty,
    intent: null,
    monthlySearches: [],
    fetchedAt: null,
    tags: [],
  };
}

beforeEach(() => {
  vi.mocked(KeywordResearchService.exportSavedKeywords).mockResolvedValue({
    rows: [
      savedKeyword("mcp", 5000, 40),
      savedKeyword("mcp vs cli", 1000, 6),
      savedKeyword("bright data alternatives", 210, 0),
    ],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ContentCalendarService.getCalendar", () => {
  it("marks posts posted or scheduled by the plan's day and matches keywords", async () => {
    // 18:00 UTC on Dec 23 is already Dec 24 in Vietnam.
    vi.useFakeTimers({
      now: new Date("2026-12-23T18:00:00Z"),
      toFake: ["Date"],
    });

    const result = await ContentCalendarService.getCalendar({
      projectId: "p1",
      projectDomain: "https://www.acme.test",
    });

    expect(result).toMatchObject({ status: "ok", today: "2026-12-24" });
    if (result.status !== "ok") return;
    expect(
      result.posts.map((p) => [
        p.slug,
        p.status,
        p.liveUrl,
        p.keyword?.searchVolume,
      ]),
    ).toEqual([
      ["mcp-vs-cli", "posted", "https://acme.test/blog/mcp-vs-cli/", 1000],
      ["bright-data-alternatives", "scheduled", null, 210],
      ["llm-grounding", "planned", null, undefined],
    ]);
  });

  it("shows the plan only on its own site's projects", async () => {
    await expect(
      ContentCalendarService.getCalendar({
        projectId: "p1",
        projectDomain: "other.test",
      }),
    ).resolves.toEqual({ status: "other_site", planDomain: "acme.test" });
  });
});
