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

export type PostIssue = {
  number: number;
  title: string;
  open: boolean;
  column: Column | null;
  state: PostState | null;
  smallKind: "fix" | "edit" | null;
  keyword: string | null;
  slug: string | null;
  check: "ok" | "problem" | null;
};

/** The value of a `Name: value` line in an issue's body. */
function bodyField(body: string, name: string): string | null {
  const match = new RegExp(
    `^[ \\t]*(?:[-*][ \\t]+)?(?:\\*\\*)?${name}(?:\\*\\*)?[ \\t]*:(?:\\*\\*)?[ \\t]*(.+)$`,
    "im",
  ).exec(body);
  const value = match?.[1].replace(/[`*]/g, "").trim();
  return value ? value.slice(0, 200) : null;
}

const SLUG_RE = /^[a-z0-9]+(?:[-_/][a-z0-9]+)*$/i;

export function readIssue(issue: GithubIssue): PostIssue {
  const labels = issue.labels.map((label) =>
    label.name.toLowerCase().replace(/:\s+/, ":"),
  );
  const state =
    POST_STATES.find((name) => labels.includes(`post:${name}`)) ?? null;
  const body = issue.body ?? "";
  const kind =
    labels.find((label) => label.startsWith("kind:"))?.slice(5) ??
    bodyField(body, "kind")?.toLowerCase();
  const slug = bodyField(body, "slug")?.replace(/^\/|\/$/g, "") ?? null;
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
    smallKind: kind === "fix" || kind === "edit" ? kind : null,
    keyword: bodyField(body, "keyword"),
    slug: slug && SLUG_RE.test(slug) ? slug : null,
    check: open
      ? null
      : labels.includes("check:problem")
        ? "problem"
        : labels.includes("check:ok")
          ? "ok"
          : null,
  };
}

export function countDrafts(issues: PostIssue[]): number {
  return issues.filter((issue) => issue.open && issue.state && !issue.smallKind)
    .length;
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

const CLOSES_RE =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)\b/gi;

const pullRank = (pull: GithubPull) =>
  pull.merged_at ? 2 : pull.state === "open" ? 1 : 0;

/**
 * The pull request of each issue. Only branches in the repository itself
 * count: on a public repo anyone can open a pull request from a fork that
 * says "Closes #12", and its text must not become our post.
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
    for (const match of (pull.body ?? "").matchAll(CLOSES_RE)) {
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
  }
  return found;
}

// ─── Ideas ───

const topicSchema = z.object({
  keyword: z.string().min(1),
  title: z.string().nullish(),
  status: z.string().nullish(),
  approved: z.boolean().nullish(),
});

/** Approved topics of seo-topics.yaml; null when the file can't be read. */
export function parseTopics(
  text: string,
): { keyword: string; title: string | null }[] | null {
  let data: unknown;
  try {
    data = parseYaml(text);
  } catch {
    return null;
  }
  const parsed = z
    .union([
      z.array(z.unknown()),
      z.object({ topics: z.array(z.unknown()) }).transform((d) => d.topics),
    ])
    .safeParse(data);
  if (!parsed.success) return null;
  return parsed.data.flatMap((entry) => {
    const topic = topicSchema.safeParse(entry);
    if (!topic.success) return [];
    const { keyword, title, status, approved } = topic.data;
    if (approved !== true && status?.toLowerCase() !== "approved") return [];
    return [{ keyword, title: title ?? null }];
  });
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
  topics: { keyword: string; title: string | null }[];
  posts: CoveringPost[];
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
  const posts = input.posts.map((post) => ({
    title: post.title,
    inSlug: new Set(keywordWords(post.slug ?? "")),
    inTitle: new Set(keywordWords(post.title)),
  }));
  const coveredBy = (keyword: string) => {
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
      intent: toIntent(row?.intent),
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
        .union([
          z.string(),
          z.record(z.string(), z.union([z.string(), z.number()])),
        ])
        .nullish(),
    }),
  ),
});

/** The newest note in a content/strategy/rewrites/<slug>.json file. */
export function latestRewrite(text: string): RewriteNote | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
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
    before:
      before == null || typeof before === "string"
        ? (before ?? null)
        : Object.entries(before)
            .map(([name, value]) => `${name} ${value}`)
            .join(", "),
  };
}
