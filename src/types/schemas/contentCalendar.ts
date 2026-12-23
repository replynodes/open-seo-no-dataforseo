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

export type ContentCalendarPostStatus = "posted" | "scheduled" | "planned";

export type ContentCalendarKeyword = {
  keyword: string;
  searchVolume: number | null;
  keywordDifficulty: number | null;
};

export type ContentCalendarPost = {
  slug: string;
  title: string;
  /** YYYY-MM-DD, a day in the plan's time zone. */
  date: string;
  status: ContentCalendarPostStatus;
  /** The live page, for posted posts. */
  liveUrl: string | null;
  keyword: ContentCalendarKeyword | null;
};

export type ContentCalendarResult =
  /** The plan is for another site than this project's. */
  | { status: "other_site"; planDomain: string }
  | {
      status: "ok";
      domain: string;
      /** Today in the plan's time zone, YYYY-MM-DD. */
      today: string;
      timeZone: string;
      posts: ContentCalendarPost[];
    };
