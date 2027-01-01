import { describe, expect, it } from "vitest";
import {
  countDrafts,
  latestRewrite,
  parseTopics,
  pullByIssue,
  rankIdeas,
  readIssue,
} from "./board";
import type { GithubIssue, GithubPull } from "./github";

function issue(overrides: Partial<GithubIssue> & { names?: string[] } = {}) {
  const { names = [], ...rest } = overrides;
  return readIssue({
    number: 1,
    title: "Sample post",
    state: "open",
    labels: ["post", ...names].map((name) => ({ name })),
    created_at: "2026-01-01T00:00:00Z",
    html_url: "https://github.com/acme/site/issues/1",
    ...rest,
  });
}

function pull(overrides: Partial<GithubPull> = {}): GithubPull {
  return {
    number: 2,
    title: "Draft",
    body: "Closes #1",
    html_url: "https://github.com/acme/site/pull/2",
    state: "open",
    updated_at: "2026-01-01T00:00:00Z",
    head: { sha: "abc", repo: { full_name: "acme/site" } },
    ...overrides,
  };
}

const column = (names: string[], extra = {}) =>
  issue({ names, ...extra }).column;

describe("post issues", () => {
  it("places issues by state label and lifecycle", () => {
    expect(column(["post:queued"])).toBe("drafting");
    expect(column(["post:changes"])).toBe("drafting");
    expect(column(["post:recheck"])).toBe("review");
    expect(column(["post:ready"])).toBe("approval");
    expect(column([], { state: "closed" })).toBe("watching");
    expect(
      column([], { state: "closed", state_reason: "not_planned" }),
    ).toBeNull();
  });

  it("reads keyword and slug lines, ignoring an unsafe slug", () => {
    expect(
      issue({ body: "**Keyword:** web search api\nSlug: /web-search-api/" }),
    ).toMatchObject({ keyword: "web search api", slug: "web-search-api" });
    expect(issue({ body: "Slug: ../secrets" }).slug).toBeNull();
  });

  it("counts open posts in a state, not small fixes or owner edits", () => {
    expect(
      countDrafts([
        issue({ names: ["post:drafting"] }),
        issue({ names: ["post:ready"] }),
        issue({ names: ["post:drafting", "kind:fix"] }),
        issue({ names: ["post:ready"], body: "Kind: edit" }),
        issue(),
        issue({ names: ["post:ready"], state: "closed" }),
      ]),
    ).toBe(2);
  });

  it("ignores a pull request from a fork that claims the issue", () => {
    const fork = pull({
      number: 9,
      updated_at: "2026-02-01T00:00:00Z",
      head: { sha: "def", repo: { full_name: "someone/site" } },
    });
    expect(pullByIssue([fork, pull()], "acme/site").get(1)?.number).toBe(2);
  });
});

const saved = (
  keyword: string,
  intent: string,
  keywordDifficulty: number,
  searchVolume: number,
) => ({ keyword, intent, keywordDifficulty, searchVolume });

describe("rankIdeas", () => {
  it("puts buyer keywords first, then easier, then more searched", () => {
    const ideas = rankIdeas({
      saved: [
        saved("how apis work", "informational", 1, 900),
        saved("search api pricing", "transactional", 30, 100),
        saved("best search api", "commercial", 10, 100),
        saved("top search api", "commercial", 10, 500),
        saved("scrape api", "commercial", 5, 50),
      ],
      topics: [],
      posts: [{ title: "Scrape API guide", slug: null, keyword: "scrape api" }],
    });
    expect(ideas.map((idea) => idea.keyword)).toEqual([
      "top search api",
      "best search api",
      "search api pricing",
      "how apis work",
    ]);
  });

  it("flags a keyword an existing post covers", () => {
    const [idea] = rankIdeas({
      saved: [saved("web search api", "commercial", 5, 10)],
      topics: [],
      posts: [
        { title: "The Web Search APIs guide", slug: null, keyword: null },
      ],
    });
    expect(idea.coveredBy).toBe("The Web Search APIs guide");
  });
});

const note = (date: string) => ({ date, why: date, changed: "x" });

describe("strategy files", () => {
  it("takes approved topics only and reports a broken file", () => {
    const yaml =
      "topics:\n  - keyword: a b\n    status: approved\n  - keyword: c d\n    status: idea\n";
    expect(parseTopics(yaml)).toEqual([{ keyword: "a b", title: null }]);
    expect(parseTopics("topics: [")).toBeNull();
  });

  it("keeps the newest rewrite note", () => {
    const file = JSON.stringify({
      slug: "s",
      rewrites: [
        { ...note("2026-01-01") },
        { ...note("2026-03-01"), before: { views: 10, clicks: 1 } },
      ],
    });
    expect(latestRewrite(file)).toMatchObject({
      date: "2026-03-01",
      before: "views 10, clicks 1",
    });
  });
});
