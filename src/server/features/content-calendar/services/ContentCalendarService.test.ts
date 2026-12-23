import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KeywordResearchService } from "@/server/features/keywords/services/KeywordResearchService";
import type { SavedKeywordRow } from "@/types/keywords";
import { ContentCalendarService } from "./ContentCalendarService";

const env = vi.hoisted(() => ({ values: {} as Record<string, string> }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async (name: string) => env.values[name],
  isHostedServerAuthMode: async () => env.values.AUTH_MODE === "hosted",
  isEveryAppServerAuthMode: async () => env.values.AUTH_MODE === "everyapp",
}));
vi.mock("@/server/features/keywords/services/KeywordResearchService", () => ({
  KeywordResearchService: { exportSavedKeywords: vi.fn() },
}));

function post(frontmatter: string) {
  return `---\n${frontmatter}\n---\n\nBody.\n`;
}

function treeResponse(files: Record<string, string>) {
  return Response.json({
    data: {
      repository: {
        object: {
          entries: Object.entries(files).map(([name, text]) => ({
            name,
            type: "blob",
            object: { text },
          })),
        },
      },
    },
  });
}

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
  env.values = {
    CONTENT_CALENDAR_GITHUB_REPO: "acme/site",
    CONTENT_CALENDAR_GITHUB_TOKEN: "token",
    CONTENT_CALENDAR_POST_URL: "https://acme.test/blog/{slug}/",
    CONTENT_CALENDAR_TIME_ZONE: "Asia/Ho_Chi_Minh",
  };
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
  vi.unstubAllGlobals();
});

describe("ContentCalendarService.getCalendar", () => {
  it("splits posts into posted, scheduled and draft by the calendar's day", async () => {
    // 18:00 UTC on Dec 23 is already Dec 24 in Vietnam.
    vi.useFakeTimers({
      now: new Date("2026-12-23T18:00:00Z"),
      toFake: ["Date"],
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        treeResponse({
          "mcp-vs-cli.mdx": post(
            'title: "MCP or a CLI?"\ndate: "2026-12-24"\nstatus: "published"',
          ),
          "bright-data-alternatives.mdx": post(
            'title: "Alternatives"\ndate: "2026-12-26"\nstatus: "published"',
          ),
          "notes.mdx": post(
            'title: "Notes"\ndate: "2026-12-20"\nstatus: "draft"',
          ),
          "old.mdx": post(
            'title: "Old"\ndate: "2026-01-01"\nstatus: "archived"',
          ),
          "README.txt": "not a post",
        }),
      ),
    );

    const result = await ContentCalendarService.getCalendar({
      projectId: "p1",
    });

    expect(result).toMatchObject({ status: "ok", today: "2026-12-24" });
    if (result.status !== "ok") return;
    expect(
      result.posts.map((p) => [
        p.slug,
        p.status,
        p.liveUrl,
        p.keyword?.keyword,
      ]),
    ).toEqual([
      ["notes", "draft", null, undefined],
      [
        "mcp-vs-cli",
        "posted",
        "https://acme.test/blog/mcp-vs-cli/",
        "mcp vs cli",
      ],
      [
        "bright-data-alternatives",
        "scheduled",
        null,
        "bright data alternatives",
      ],
    ]);
  });

  it("asks for setup until a repo and token are set", async () => {
    env.values = { CONTENT_CALENDAR_GITHUB_REPO: "acme/site" };
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      ContentCalendarService.getCalendar({ projectId: "p1" }),
    ).resolves.toEqual({ status: "not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stays off on hosted deployments, where every workspace would see the repo", async () => {
    env.values.AUTH_MODE = "hosted";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      ContentCalendarService.getCalendar({ projectId: "p1" }),
    ).resolves.toEqual({ status: "not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
