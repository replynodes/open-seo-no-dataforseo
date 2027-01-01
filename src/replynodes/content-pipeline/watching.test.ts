import { describe, expect, it, vi } from "vitest";
import { findPublished, listPublished, calendarPosts } from "./published";
import type { PostCard } from "./schema";
import { ageNote, watchingOrder, withoutFiled } from "./watching";

const blog = (files: Record<string, string>) => ({
  listFiles: async () => Object.keys(files).map((slug) => `${slug}.mdx`),
  readFile: vi.fn(
    async (path: string) =>
      files[path.replace(/^content\/blog\/|\.mdx$/g, "")] ?? null,
  ),
});

const [planned] = calendarPosts;

describe("published posts", () => {
  it("adds the files the plan lacks, reading only those", async () => {
    const github = blog({
      [planned.slug]: "text",
      "extra-post": "---\ntitle: Extra\ndate: 2026-01-02\n---\nText",
      "a-draft": "---\nstatus: draft\n---\nText",
    });
    const posts = await listPublished(github);
    expect(posts).toHaveLength(calendarPosts.length + 1);
    expect(posts.at(-1)).toMatchObject({ slug: "extra-post", title: "Extra" });
    expect(github.readFile).not.toHaveBeenCalledWith(
      `content/blog/${planned.slug}.mdx`,
    );
  });

  it("reads nothing for a slug that isn't published", async () => {
    const github = blog({ "extra-post": "Text" });
    expect(await findPublished(github, "../strategy/secrets")).toBeNull();
    expect(github.readFile).not.toHaveBeenCalled();
    expect(await findPublished(github, "extra-post")).toMatchObject({
      slug: "extra-post",
    });
  });

  it("drops a published post that has an issue card", () => {
    expect(
      withoutFiled([{ slug: "a" }, { slug: "b" }], [{ slug: "a" }]),
    ).toEqual([{ slug: "b" }]);
  });
});

function card(title: string, views: number, check: "problem" | null): PostCard {
  return {
    number: null,
    slug: title,
    title,
    column: "watching",
    state: null,
    smallKind: null,
    keyword: null,
    briefUnreadable: false,
    liveUrl: null,
    scheduledFor: null,
    publishedOn: null,
    ageNote: null,
    slugUnknown: false,
    check,
    stats: { views, clicks: 0, position: null },
    rewrite: null,
  };
}

const at = (publishedOn: string, views: number, rewrittenOn?: string) =>
  ageNote({
    publishedOn,
    views,
    rewrittenOn: rewrittenOn ?? null,
    today: "2026-03-01",
  });

describe("Watching", () => {
  it("puts problems first, then the most viewed", () => {
    const cards = [
      card("quiet", 1, null),
      card("busy", 900, null),
      card("broken", 5, "problem"),
    ];
    cards.sort(watchingOrder);
    expect(cards.map((entry) => entry.title)).toEqual([
      "broken",
      "busy",
      "quiet",
    ]);
  });

  it("says when it is too early to judge", () => {
    expect(at("2026-02-27", 0)).toBe("first_numbers");
    expect(at("2026-02-20", 40)).toBe("too_early");
    expect(at("2026-01-01", 40, "2026-02-25")).toBe("too_early");
    expect(at("2026-01-01", 0)).toBeNull();
  });
});
