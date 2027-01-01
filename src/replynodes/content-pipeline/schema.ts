import { z } from "zod";
import type { KeywordIntent } from "@/types/keywords";

export const pipelineProjectSchema = z.object({
  projectId: z.string().min(1),
});

const issueNumber = z.number().int().positive();
const slug = z
  .string()
  .max(200)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i);

export const pipelinePostSchema = pipelineProjectSchema.extend({
  /** An issue number, or the slug of a published post without an issue. */
  ref: z.union([issueNumber, slug]),
});

/** What the side panel shows: an issue, a published post or an idea. */
export const pipelineSearchSchema = z.object({
  post: issueNumber.optional().catch(undefined),
  slug: slug.optional().catch(undefined),
  idea: z.string().max(200).optional().catch(undefined),
});
export type PipelineSearch = z.infer<typeof pipelineSearchSchema>;

/** The state labels, each with the `post:` prefix. */
export const POST_STATES = [
  "stopped",
  "changes",
  "recheck",
  "ready",
  "reviewing",
  "drafting",
  "queued",
] as const;
export type PostState = (typeof POST_STATES)[number];

export type Column = "drafting" | "review" | "approval" | "watching";

export type RewriteNote = {
  date: string;
  issue: number | null;
  why: string;
  changed: string;
  before: string | null;
};

export type PageStats = {
  views: number;
  clicks: number;
  /** Null when the page had no views. */
  position: number | null;
};

export type IdeaCard = {
  keyword: string;
  title: string | null;
  approvedTopic: boolean;
  intent: KeywordIntent;
  keywordDifficulty: number | null;
  searchVolume: number | null;
  why: string;
  /** The title of a post that already covers the keyword. */
  coveredBy: string | null;
};

export type AgeNote = "first_numbers" | "too_early";

export type PostCard = {
  /** Null for a published post without an issue. */
  number: number | null;
  slug: string | null;
  title: string;
  column: Column;
  state: PostState | null;
  /** A small fix or an owner edit: not counted as a draft. */
  smallKind: "fix" | "edit" | null;
  keyword: string | null;
  /** The issue has no brief we can read. */
  briefUnreadable: boolean;
  liveUrl: string | null;
  /** Approved, with a publish date still ahead. */
  scheduledFor: string | null;
  publishedOn: string | null;
  ageNote: AgeNote | null;
  /** Live, but nothing we read names its slug: no numbers, no link. */
  slugUnknown: boolean;
  check: "ok" | "problem" | null;
  /** Watching only, when Search Console answered. */
  stats: PageStats | null;
  rewrite: RewriteNote | null;
};

export type SearchConsoleStatus = "ok" | "not_connected" | "error";

export type PipelineBoard =
  | { status: "not_set_up"; missing: string[] }
  | { status: "unavailable" }
  | { status: "other_site"; domain: string }
  | { status: "github_error"; message: string }
  | {
      status: "ok";
      ideas: IdeaCard[];
      ideaTotal: number;
      posts: PostCard[];
      drafts: number;
      maxDrafts: number;
      searchConsole: SearchConsoleStatus;
      /** content/strategy/seo-topics.yaml exists but could not be read. */
      topicsUnreadable: boolean;
      /** Why the buttons are hidden; null when the token can write. */
      noWrite: string | null;
    };

export type PipelinePost = {
  title: string;
  liveUrl: string | null;
  /** Approved, with a publish date still ahead. */
  scheduledFor: string | null;
  publishedOn: string | null;
  post: {
    title: string;
    description: string | null;
    markdown: string;
    wordCount: number;
  } | null;
  /** Null for a published post without an issue. */
  issue: {
    number: number;
    url: string;
    column: Column | null;
    state: PostState | null;
    briefUnreadable: boolean;
    open: boolean;
    check: "ok" | "problem" | null;
    smallKind: "fix" | "edit" | null;
    keywords: {
      keyword: string;
      intent: KeywordIntent;
      keywordDifficulty: number | null;
      searchVolume: number | null;
    }[];
    pullRequest: {
      number: number;
      url: string;
      title: string;
      state: "open" | "merged" | "closed";
    } | null;
    review:
      | { status: "unverified" }
      | {
          status: "ok";
          author: string;
          at: string;
          passed: boolean;
          /** The reviewed commit is not the pull request's newest. */
          outdated: boolean;
          commit: string;
          checks: { passed: boolean; name: string; note: string }[];
        }
      | null;
    history: { at: string; label: string }[];
  } | null;
};

export type PipelinePerformance =
  | { status: "not_live" | "not_connected" | "error" }
  | {
      status: "ok";
      current: PageStats;
      previous: PageStats;
      daily: { date: string; views: number; clicks: number }[];
      queries: {
        query: string;
        views: number;
        clicks: number;
        position: number;
      }[];
    };

// ─── Actions ───
// The browser sends an issue number, slug or keyword and what was typed. The
// server looks everything else up again.

const oneLine = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    // oxlint-disable-next-line no-control-regex -- the watcher refuses them
    .regex(/^[^\u0000-\u001f\u007f\u2028\u2029]*$/, "Use one line");

/** A path on replynodes.com, as the watcher accepts it. */
export const LINK_RE = /^\/(?!\/)[A-Za-z0-9/_-]{0,200}$/;

const briefFields = {
  linkTo: z.array(z.string().regex(LINK_RE)).max(5),
  /** Used only when the server doesn't know it. */
  volume: z.number().int().min(0).max(100_000_000).optional(),
  difficulty: z.number().min(0).max(100).optional(),
};

export const writePostSchema = pipelineProjectSchema.extend({
  keyword: oneLine(120),
  ...briefFields,
});

export const planRewriteSchema = pipelinePostSchema.extend({
  reason: oneLine(500),
  /** Used only when the server doesn't know it. */
  keyword: oneLine(120).optional(),
  ...briefFields,
});

export const actionFormSchema = pipelineProjectSchema.extend({
  target: z.union([
    z.object({ keyword: oneLine(120) }),
    z.object({ ref: z.union([issueNumber, slug]) }),
  ]),
});

export const issueActionSchema = pipelineProjectSchema.extend({
  issueNumber,
});

export const approveSchema = issueActionSchema.extend({
  /** Only for a new post. */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  /** The commit whose diff was on screen; it is only compared. */
  seenHead: z.string().regex(/^[0-9a-f]{7,40}$/i),
});

export const askChangesSchema = issueActionSchema.extend({
  note: z.string().trim().min(1).max(2000),
});

/** What was done, or why not: safe to show. */
export type ActionResult = { ok: boolean; message: string };

/** What the server knows for a brief; null is asked for. */
export type ActionForm =
  | { ok: false; message: string }
  | {
      ok: true;
      keyword: string | null;
      volume: number | null;
      difficulty: number | null;
    };

export type Approval =
  | { ok: false; message: string }
  | {
      ok: true;
      /** A new post gets a date; the others get lastModified. */
      isNew: boolean;
      head: string;
      date: string;
      today: string;
      files: { path: string; status: string; patch: string }[];
    };
