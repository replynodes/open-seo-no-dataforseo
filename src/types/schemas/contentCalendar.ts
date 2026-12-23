import { z } from "zod";

export const contentCalendarProjectSchema = z.object({
  projectId: z.string().min(1),
});

/** `?month=2026-12` on the calendar page. */
export const contentCalendarSearchSchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional()
    .catch(undefined),
});

export type ContentCalendarPostStatus = "posted" | "scheduled" | "draft";

export type ContentCalendarKeyword = {
  keyword: string;
  searchVolume: number | null;
  keywordDifficulty: number | null;
};

export type ContentCalendarPost = {
  slug: string;
  title: string;
  /** YYYY-MM-DD, a day in the calendar's time zone. */
  date: string;
  status: ContentCalendarPostStatus;
  /** The live page, for posted posts. */
  liveUrl: string | null;
  /** The source file on GitHub. */
  sourceUrl: string;
  keyword: ContentCalendarKeyword | null;
};

export type ContentCalendarResult =
  | { status: "not_configured" }
  | {
      status: "error";
      reason: "unauthorized" | "not_found" | "unavailable";
      repo: string;
    }
  | {
      status: "ok";
      repo: string;
      branch: string;
      path: string;
      /** Today in the calendar's time zone, YYYY-MM-DD. */
      today: string;
      timeZone: string;
      posts: ContentCalendarPost[];
    };
