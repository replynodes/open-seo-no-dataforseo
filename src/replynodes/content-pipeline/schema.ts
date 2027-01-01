import { z } from "zod";
import type { KeywordIntent } from "@/types/keywords";

export const pipelineProjectSchema = z.object({
  projectId: z.string().min(1),
});

export const pipelinePostSchema = pipelineProjectSchema.extend({
  issueNumber: z.number().int().positive(),
});

export const pipelineSearchSchema = z.object({
  post: z.number().int().positive().optional().catch(undefined),
});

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

export type PostCard = {
  number: number;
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
    };

export type PipelinePost = {
  number: number;
  title: string;
  issueUrl: string;
  column: Column | null;
  state: PostState | null;
  keywords: {
    keyword: string;
    intent: KeywordIntent;
    keywordDifficulty: number | null;
    searchVolume: number | null;
  }[];
  liveUrl: string | null;
  pullRequest: {
    number: number;
    url: string;
    title: string;
    state: "open" | "merged" | "closed";
  } | null;
  briefUnreadable: boolean;
  scheduledFor: string | null;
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
  post: {
    title: string;
    description: string | null;
    markdown: string;
    wordCount: number;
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
