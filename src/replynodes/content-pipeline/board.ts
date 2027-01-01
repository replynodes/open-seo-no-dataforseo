import { z } from "zod";
import { parse as parseYaml } from "yaml";
import { keywordWords } from "@/replynodes/keywordWords";
import type { GithubIssue, GithubPull } from "./github";
import {
  POST_STATES,
  type Column,
  type IdeaCard,
  type PostState,
  type RewriteNote,
} from "./schema";
import { normalizeKeyword } from "@/shared/keyword-text";
import type { KeywordIntent } from "@/types/keywords";

// Plain rules that turn GitHub issues and saved keywords into cards. No I/O.

const COLUMN_BY_STATE: Record<PostState, Column> = {
  queued: "drafting",
  drafting: "drafting",
  changes: "drafting",
  stopped: "drafting",
  reviewing: "review",
  recheck: "review",
  ready: "approval",
};

const text = z.string().max(2000);
const briefSchema = z.object({
  version: z.literal(1),
  kind: z.enum(["new", "rewrite", "edit", "fix"]),
  keyword: text.nullish(),
  volume: z.number().nullish(),
  difficulty: z.number().nullish(),
  slug: text.nullish(),
});
export type Brief = z.infer<typeof briefSchema>;

/** The issue's one ```json block; null when it is missing or not a brief. */
export function parseBrief(body: string): Brief | null {
  const blocks = [
    ...body.matchAll(
      /^[ \t]*```json[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```[ \t]*\r?$/gim,
    ),
  ];
  if (blocks.length !== 1) return null;
  try {
    return briefSchema.parse(JSON.parse(blocks[0][1]));
  } catch {
    return null;
  }
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;

/** "/blog/slug/" or "slug" as a slug; null when it is neither. */
export function toSlug(value: string | null | undefined): string | null {
  const slug = value?.replace(/^\/?(?:blog\/)?|\/$/g, "") ?? "";
  return SLUG_RE.test(slug) ? slug : null;
}

export type PostIssue = {
  number: number;
  title: string;
  open: boolean;
  column: Column | null;
  state: PostState | null;
  /** Null when the brief can't be read. */
  brief: Brief | null;
  smallKind: "fix" | "edit" | null;
  keyword: string | null;
  slug: string | null;
  check: "ok" | "problem" | null;
};

export function readIssue(issue: GithubIssue): PostIssue {
  const labels = issue.labels.map((label) => label.name.toLowerCase());
  const state =
    POST_STATES.find((name) => labels.includes(`post:${name}`)) ?? null;
  const brief = parseBrief(issue.body ?? "");
  const open = issue.state === "open";
  const dropped =
    !open && (issue.state_reason === "not_planned" || state === "stopped");
  return {
    number: issue.number,
    title: issue.title,
    open,
    column: open
      ? state
        ? COLUMN_BY_STATE[state]
        : "drafting"
      : dropped
        ? null
        : "watching",
    state,
    brief,
    smallKind:
      brief?.kind === "fix" || brief?.kind === "edit" ? brief.kind : null,
    keyword: brief?.keyword ?? null,
    slug: toSlug(brief?.slug),
    check: open
      ? null
      : labels.includes("check:problem")
        ? "problem"
        : labels.includes("check:ok")
          ? "ok"
          : null,
  };
}

const BRANCH_RE = /^post\/(\d+)-(.+)$/;

const pullRank = (pull: GithubPull) =>
  pull.merged_at ? 2 : pull.state === "open" ? 1 : 0;

/**
 * The pull request of each issue, by its branch post/<issue>-<slug>. Only
 * branches in the repository itself count: on a public repo anyone can open a
 * pull request from a fork, and its text must not become our post.
 */
export function pullByIssue(
  pulls: GithubPull[],
  repo: string,
): Map<number, GithubPull> {
  const found = new Map<number, GithubPull>();
  for (const pull of pulls) {
    if (pull.head.repo?.full_name.toLowerCase() !== repo.toLowerCase()) {
      continue;
    }
    const match = BRANCH_RE.exec(pull.head.ref);
    if (!match) continue;
    const number = Number(match[1]);
    const current = found.get(number);
    if (
      !current ||
      pullRank(pull) > pullRank(current) ||
      (pullRank(pull) === pullRank(current) &&
        pull.updated_at > current.updated_at)
    ) {
      found.set(number, pull);
    }
  }
  return found;
}

/**
 * The issue with what its pull request says: the slug from its branch, and a
 * merged pull request means approved, whatever the issue's labels say.
 */
export function withPull(
  issue: PostIssue,
  pull: GithubPull | undefined,
): PostIssue {
  if (!pull) return issue;
  const slug = toSlug(BRANCH_RE.exec(pull.head.ref)?.[2]) ?? issue.slug;
  const approved = pull.merged_at && issue.column;
  return { ...issue, slug, column: approved ? "watching" : issue.column };
}

export function countDrafts(issues: PostIssue[]): number {
  return issues.filter(
    (issue) =>
      issue.open &&
      issue.state &&
      issue.column !== "watching" &&
      !issue.smallKind,
  ).length;
}

/** One card per live post: the newest closed issue for each slug. */
export function latestPerSlug(issues: PostIssue[]): PostIssue[] {
  const seen = new Set<string>();
  const newestFirst = [...issues];
  newestFirst.sort((a, b) => b.number - a.number);
  return newestFirst.filter((issue) => {
    if (!issue.slug) return true;
    if (seen.has(issue.slug)) return false;
    seen.add(issue.slug);
    return true;
  });
}

// ─── Ideas ───

const topicSchema = z.object({
  state: z.string(),
  primary_query: z.string().min(1),
  secondary_queries: z.array(z.string()).nullish().catch(null),
  search_intent: z.string().nullish().catch(null),
  working_title: z.string().nullish().catch(null),
  published_slug: z.string().nullish().catch(null),
});

export type Topics = {
  approved: { keyword: string; title: string | null; intent: string | null }[];
  /** Published topics: posts that already cover their keywords. */
  published: CoveringPost[];
};

/** seo-topics.yaml; null when the file can't be read. */
export function parseTopics(file: string): Topics | null {
  let data: unknown;
  try {
    data = parseYaml(file);
  } catch {
    return null;
  }
  const parsed = z.object({ topics: z.array(z.unknown()) }).safeParse(data);
  if (!parsed.success) return null;
  const topics: Topics = { approved: [], published: [] };
  for (const entry of parsed.data.topics) {
    const topic = topicSchema.safeParse(entry);
    if (!topic.success) continue;
    const { state, primary_query, secondary_queries, working_title } =
      topic.data;
    if (state === "approved") {
      topics.approved.push({
        keyword: primary_query,
        title: working_title ?? null,
        intent: topic.data.search_intent ?? null,
      });
    } else if (state === "published") {
      const slug = toSlug(topic.data.published_slug);
      for (const keyword of [primary_query, ...(secondary_queries ?? [])]) {
        topics.published.push({
          title: working_title ?? slug ?? primary_query,
          slug,
          keyword,
        });
      }
    }
  }
  return topics;
}

export type IdeaKeyword = {
  keyword: string;
  intent: string | null;
  keywordDifficulty: number | null;
  searchVolume: number | null;
};

export type CoveringPost = {
  title: string;
  slug: string | null;
  keyword: string | null;
};

export function toIntent(value: string | null | undefined): KeywordIntent {
  switch (value) {
    case "informational":
    case "commercial":
    case "transactional":
    case "navigational":
      return value;
    default:
      return "unknown";
  }
}

const isBuyer = (intent: KeywordIntent) =>
  intent === "commercial" || intent === "transactional";

function reason(idea: Omit<IdeaCard, "why" | "coveredBy">): string {
  const intent = isBuyer(idea.intent)
    ? `Buyer keyword (${idea.intent})`
    : idea.intent === "unknown"
      ? "Intent unknown"
      : `${idea.intent[0].toUpperCase()}${idea.intent.slice(1)} intent`;
  const difficulty =
    idea.keywordDifficulty === null
      ? "difficulty unknown"
      : `difficulty ${idea.keywordDifficulty}`;
  const volume =
    idea.searchVolume === null
      ? "searches unknown"
      : `${idea.searchVolume.toLocaleString("en-US")} searches a month`;
  return `${idea.approvedTopic ? "Approved topic · " : ""}${intent} · ${difficulty} · ${volume}`;
}

/**
 * Keywords worth writing about next: saved keywords and approved topics that
 * no post is filed under. Buyer keywords first, then lower difficulty, then
 * more searches.
 */
export function rankIdeas(input: {
  saved: IdeaKeyword[];
  topics: Topics["approved"];
  /** Posts with an issue: their keyword is taken. */
  posts: CoveringPost[];
  /** Posts already on the site: their keywords are flagged. */
  published?: CoveringPost[];
}): IdeaCard[] {
  // A keyword saved for several markets keeps the one with most searches.
  const saved = new Map<string, IdeaKeyword>();
  for (const row of input.saved) {
    const key = normalizeKeyword(row.keyword);
    const current = saved.get(key);
    if (current && (current.searchVolume ?? -1) >= (row.searchVolume ?? -1)) {
      continue;
    }
    saved.set(key, row);
  }
  const topics = new Map(
    input.topics.map((topic) => [normalizeKeyword(topic.keyword), topic]),
  );
  const filed = new Set(
    input.posts.flatMap((post) =>
      post.keyword ? [normalizeKeyword(post.keyword)] : [],
    ),
  );
  const covering = [...input.posts, ...(input.published ?? [])];
  const posts = covering.map((post) => ({
    title: post.title,
    keyword: post.keyword ? normalizeKeyword(post.keyword) : null,
    inSlug: new Set(keywordWords(post.slug ?? "")),
    inTitle: new Set(keywordWords(post.title)),
  }));
  const coveredBy = (keyword: string) => {
    const key = normalizeKeyword(keyword);
    const named = posts.find((post) => post.keyword === key);
    if (named) return named.title;
    const words = keywordWords(keyword);
    // One word is too loose to call a keyword covered.
    if (words.length < 2) return null;
    return (
      posts.find(
        (post) =>
          words.every((word) => post.inSlug.has(word)) ||
          words.every((word) => post.inTitle.has(word)),
      )?.title ?? null
    );
  };

  const ideas: IdeaCard[] = [];
  for (const key of new Set([...saved.keys(), ...topics.keys()])) {
    if (filed.has(key)) continue;
    const row = saved.get(key);
    const topic = topics.get(key);
    const idea = {
      keyword: row?.keyword ?? topic?.keyword ?? key,
      title: topic?.title ?? null,
      approvedTopic: Boolean(topic),
      intent: toIntent(row?.intent ?? topic?.intent),
      keywordDifficulty: row?.keywordDifficulty ?? null,
      searchVolume: row?.searchVolume ?? null,
    };
    ideas.push({
      ...idea,
      why: reason(idea),
      coveredBy: coveredBy(idea.keyword),
    });
  }
  ideas.sort(
    (a, b) =>
      Number(isBuyer(b.intent)) - Number(isBuyer(a.intent)) ||
      (a.keywordDifficulty ?? 101) - (b.keywordDifficulty ?? 101) ||
      (b.searchVolume ?? -1) - (a.searchVolume ?? -1) ||
      a.keyword.localeCompare(b.keyword),
  );
  return ideas;
}

// ─── Rewrite notes ───

const rewriteFileSchema = z.object({
  rewrites: z.array(
    z.object({
      date: z.string(),
      issue: z.number().int().nullish(),
      why: z.string(),
      changed: z.string(),
      before: z
        .object({
          views: z.number().nullish(),
          clicks: z.number().nullish(),
          position: z.number().nullish(),
          from: z.string().nullish(),
          to: z.string().nullish(),
        })
        .nullish()
        .catch(null),
    }),
  ),
});

function beforeText(
  before: NonNullable<
    z.infer<typeof rewriteFileSchema>["rewrites"][number]["before"]
  >,
): string | null {
  const numbers = (["views", "clicks", "position"] as const)
    .flatMap((name) => (before[name] == null ? [] : `${name} ${before[name]}`))
    .join(", ");
  const dates =
    before.from && before.to ? ` (${before.from} to ${before.to})` : "";
  return numbers ? numbers + dates : null;
}

/** The newest note in a content/strategy/rewrites/<slug>.json file. */
export function latestRewrite(file: string): RewriteNote | null {
  let data: unknown;
  try {
    data = JSON.parse(file);
  } catch {
    return null;
  }
  const parsed = rewriteFileSchema.safeParse(data);
  if (!parsed.success) return null;
  const rewrites = [...parsed.data.rewrites];
  rewrites.sort((a, b) => b.date.localeCompare(a.date));
  const latest = rewrites.at(0);
  if (!latest) return null;
  const { date, issue, why, changed, before } = latest;
  return {
    date,
    issue: issue ?? null,
    why,
    changed,
    before: before ? beforeText(before) : null,
  };
}
