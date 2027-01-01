import { beforeEach, describe, expect, it, vi } from "vitest";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { askForChanges, checkAgain, planRewrite, writePost } from "./actions";
import { approval, approve } from "./approve";
import { fakeGithub, type FakeGithub } from "./fakeGithub";

vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: vi.fn(),
  isHostedServerAuthMode: async () => false,
  isEveryAppServerAuthMode: async () => false,
}));
const mocks = vi.hoisted(() => ({ keywords: vi.fn(), pages: vi.fn() }));
vi.mock("@/server/features/keywords/services/KeywordResearchService", () => ({
  KeywordResearchService: { exportSavedKeywords: mocks.keywords },
}));
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: { getPerformance: mocks.pages },
}));
vi.mock("@/server/features/gsc/services/searchPerformance", () => ({
  withGscConnection: async (work: () => Promise<object>) => ({
    connected: true,
    ...(await work()),
  }),
}));

const project = { projectId: "p1", projectDomain: "replynodes.com" };
const TOKEN = "secret-token-value";
let github: FakeGithub;

beforeEach(() => {
  github = fakeGithub("owner/site");
  vi.stubGlobal("fetch", github.fetch);
  vi.mocked(getOptionalEnvValue).mockImplementation(async (name) =>
    name === "BOARD_GITHUB_REPO"
      ? "owner/site"
      : name === "BOARD_GITHUB_TOKEN"
        ? TOKEN
        : undefined,
  );
  mocks.keywords.mockResolvedValue({
    rows: [
      {
        keyword: "sample keyword",
        intent: "commercial",
        keywordDifficulty: 20,
        searchVolume: 100,
      },
    ],
  });
  mocks.pages.mockResolvedValue({
    rows: [{ impressions: 200, clicks: 5, position: 7.5 }],
  });
});

const write = () =>
  writePost(project, { keyword: "sample keyword", linkTo: ["/blog/a/"] });

const briefOf = (body: string): unknown =>
  JSON.parse(body.replace(/^```json\n|\n```\n$/g, ""));

const ask = () =>
  askForChanges(project, { issueNumber: 7, note: "Shorter intro" });

describe("Write post", () => {
  it("opens a queued issue with every key of the brief", async () => {
    expect(await write()).toMatchObject({ ok: true });
    const [issue] = github.issues;
    expect(issue.labels).toEqual(["post", "post:queued"]);
    expect(briefOf(issue.body)).toEqual({
      version: 1,
      request_id: expect.stringMatching(/^board-new-[a-z0-9-]+$/) as unknown,
      kind: "new",
      keyword: "sample keyword",
      volume: 100,
      difficulty: 20,
      ranking_now: [],
      link_to: ["/blog/a/"],
    });
  });

  it("never opens a second issue for a keyword", async () => {
    const results = await Promise.all([write(), write()]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect((await write()).message).toMatch("already open");
    expect(github.issues).toHaveLength(1);
  });

  it("stops at the draft limit", async () => {
    for (let n = 1; n <= 5; n++) github.addIssue(n, ["post:drafting"]);
    expect((await write()).message).toMatch("draft limit: 5 of 5");
    expect(github.writes).toEqual([]);
  });

  it("refuses a keyword that isn't an idea", async () => {
    const result = await writePost(project, {
      keyword: "made up by the browser",
      linkTo: [],
    });
    expect(result.ok).toBe(false);
    expect(github.writes).toEqual([]);
  });

  it("writes nothing with a token that can't write", async () => {
    github.readOnly = true;
    expect((await write()).message).toMatch("can’t write");
    expect(github.writes).toEqual([]);
  });

  it("never puts the token in what it says", async () => {
    github.failing = "POST /issues";
    const result = await write();
    expect(result.ok).toBe(false);
    expect(result.message).not.toContain(TOKEN);
  });
});

describe("Plan a rewrite", () => {
  it("records the last 28 days as the numbers before", async () => {
    github.blog = ["a-live-post"];
    github.files.main["content/blog/a-live-post.mdx"] =
      '---\ntitle: A\ndate: "2026-01-02"\n---\nText';
    const result = await planRewrite(project, {
      ref: "a-live-post",
      reason: "Clicks fell.",
      keyword: "sample keyword",
      volume: 90,
      difficulty: 10,
      linkTo: [],
    });
    expect(result).toMatchObject({ ok: true });
    expect(briefOf(github.issues[0].body)).toMatchObject({
      kind: "rewrite",
      slug: "a-live-post",
      reason: "Clicks fell.",
      before: { views: 200, clicks: 5, position: 7.5 },
    });
  });
});

const POST = "content/blog/new-post.mdx";
const draft = (date: string) =>
  `---\ntitle: "New"\ndate: "${date}"\nlastModified: "2026-01-01"\n---\n\nBody\n`;

/** Issue 7, ready, with a reviewed pull request on its branch. */
function ready(kind: "new" | "rewrite" | "fix" = "new") {
  github.addIssue(7, ["post:ready"], { kind });
  github.addPull(12, "post/7-new-post", { [POST]: draft("2026-01-01") });
}

const press = (date = "2099-03-04") =>
  approve(project, { issueNumber: 7, date, seenHead: github.head(12) });

describe("Approve and schedule", () => {
  it("sets only the date line, then merges that commit", async () => {
    ready();
    const seen = github.head(12);
    expect(await approval(project, { issueNumber: 7 })).toMatchObject({
      ok: true,
      head: seen,
    });
    expect(await press()).toMatchObject({ ok: true });
    expect(github.writes).toEqual([`PUT /contents/${POST}`, "PUT merge"]);
    expect(github.files[github.head(12)][POST]).toBe(draft("2099-03-04"));
    expect(github.merged).toEqual({ sha: github.head(12), number: 12 });
  });

  it("keeps a rewrite's date and sets lastModified", async () => {
    ready("rewrite");
    await press();
    expect(github.files[github.head(12)][POST]).toMatch(
      /date: "2026-01-01"\nlastModified: "(?!2026-01-01)/,
    );
  });

  it("refuses when the branch moved since the review", async () => {
    ready();
    github.push(12, { [POST]: draft("2026-01-01").replace("Body", "Other") });
    expect((await press()).message).toMatch("changed since the review");
    expect(github.writes).toEqual([]);
  });

  it("refuses a commit that isn't the one on screen", async () => {
    ready();
    const result = await approve(project, {
      issueNumber: 7,
      date: "2099-03-04",
      seenHead: "0000000",
    });
    expect(result.message).toMatch("moved since you looked");
    expect(github.writes).toEqual([]);
  });

  it("refuses failed checks", async () => {
    ready();
    github.checks = [{ status: "completed", conclusion: "failure" }];
    expect((await press()).message).toMatch("Checks have failed");
    expect(github.writes).toEqual([]);
  });

  it("says what was done when the merge fails, and can be retried", async () => {
    ready();
    github.failing = "PUT merge";
    const first = await press();
    expect(first.message).toMatch(
      "The date is set on the branch. Pull request #12 was NOT merged",
    );
    github.failing = null;
    expect(await press()).toMatchObject({ ok: true });
  });

  it("ignores a fork's branch of the same name", async () => {
    github.addIssue(7, ["post:ready"]);
    github.addPull(12, "post/7-new-post", {}, "stranger/site");
    expect((await press("2099-03-04")).ok).toBe(false);
    expect(github.writes).toEqual([]);
  });

  it("merges nothing it couldn't show", async () => {
    ready();
    github.noPatch = true;
    expect((await press()).message).toMatch("too large to show");
    expect(github.writes).toEqual([]);
  });

  it("refuses a date in the past", async () => {
    ready();
    expect((await press("2020-01-01")).message).toMatch("later date");
    expect(github.writes).toEqual([]);
  });
});

describe("Ask for changes", () => {
  it("comments on the pull request and adds post:changes", async () => {
    ready();
    expect(await ask()).toMatchObject({ ok: true });
    expect(github.comments[12].at(-1)?.body).toBe("Shorter intro");
    expect(github.issues[0].labels).toContain("post:changes");
  });

  it("refuses after an approval left its own commit on the branch", async () => {
    ready();
    github.failing = "PUT merge";
    await press();
    expect((await ask()).message).toMatch("the watcher would stop");
  });

  it("asks nothing of the watcher for a small fix", async () => {
    ready("fix");
    expect((await ask()).message).toMatch("no changes to a small fix");
    expect(github.writes).toEqual([]);
  });

  it("says the label is missing when only the note got through", async () => {
    ready();
    github.failing = "POST /labels";
    expect((await ask()).message).toMatch(
      "note is on pull request #12, but post:changes was NOT added",
    );
  });
});

describe("Check again", () => {
  it("adds post:check to a post published with a problem only", async () => {
    github.addIssue(3, ["check:problem"], { closed: true });
    github.addIssue(4, ["check:ok"], { closed: true });
    expect((await checkAgain(project, { issueNumber: 4 })).ok).toBe(false);
    expect((await checkAgain(project, { issueNumber: 3 })).ok).toBe(true);
    expect(github.issues[0].labels).toContain("post:check");
  });
});
