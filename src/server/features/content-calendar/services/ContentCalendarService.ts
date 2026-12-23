import { z } from "zod";
import planJson from "../../../../../content/calendar.json";
import { KeywordResearchService } from "@/server/features/keywords/services/KeywordResearchService";
import { normalizeKeyword } from "@/shared/keyword-text";
import { normalizeDomain } from "@/types/schemas/domain";
import type {
  ContentCalendarKeyword,
  ContentCalendarPost,
  ContentCalendarResult,
} from "@/types/schemas/contentCalendar";

// The content calendar shows a static publishing plan, content/calendar.json,
// kept in this repo next to the code. It is information only: nothing here
// publishes, schedules or edits posts. A post dated today or earlier counts as
// posted, a later one as scheduled, and an entry marked "planned" is an idea
// with a date but no post yet. The plan belongs to one site (`domain`), so
// only projects for that site show it.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const planSchema = z.object({
  domain: z.string().min(1),
  /** A post's live URL, with `{slug}`. */
  postUrl: z.string().includes("{slug}"),
  /** The time zone of the plan's dates. */
  timeZone: z.string().min(1),
  posts: z.array(
    z.object({
      date: z.string().regex(DATE_RE),
      slug: z.string().min(1),
      title: z.string().min(1),
      keyword: z.string().min(1).optional(),
      status: z.literal("planned").optional(),
    }),
  ),
});

/** The day `now` falls on in `timeZone`, YYYY-MM-DD ("en-CA" formats it so). */
function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function sameSite(projectDomain: string | null, planDomain: string): boolean {
  if (!projectDomain) return false;
  try {
    return normalizeDomain(projectDomain) === normalizeDomain(planDomain);
  } catch {
    return false;
  }
}

// ─── Matching posts to saved keywords ───

/** Words of a keyword, slug or title, with a plural "s" dropped. */
function words(text: string): string[] {
  return normalizeKeyword(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) =>
      word.length > 3 && word.endsWith("s") && !word.endsWith("ss")
        ? word.slice(0, -1)
        : word,
    );
}

type SavedKeywordMetrics = ContentCalendarKeyword & { words: string[] };

/**
 * One entry per keyword text. A keyword saved for several markets keeps the
 * row with the most searches.
 */
async function loadSavedKeywords(
  projectId: string,
): Promise<Map<string, SavedKeywordMetrics>> {
  const { rows } = await KeywordResearchService.exportSavedKeywords({
    projectId,
    sort: "searchVolume",
    order: "desc",
  });
  const byKeyword = new Map<string, SavedKeywordMetrics>();
  for (const row of rows) {
    const key = normalizeKeyword(row.keyword);
    const current = byKeyword.get(key);
    const volume = row.searchVolume ?? -1;
    if (current && (current.searchVolume ?? -1) >= volume) continue;
    byKeyword.set(key, {
      keyword: row.keyword,
      searchVolume: row.searchVolume,
      keywordDifficulty: row.keywordDifficulty,
      words: words(row.keyword),
    });
  }
  return byKeyword;
}

/**
 * The post's keyword: the one its plan entry names, or else the longest saved
 * keyword (two words or more) whose every word is in the post's slug or
 * title. One-word keywords are too loose to guess from.
 */
function matchKeyword(
  post: { slug: string; title: string; keyword?: string },
  saved: Map<string, SavedKeywordMetrics>,
): ContentCalendarKeyword | null {
  if (post.keyword) {
    const found = saved.get(normalizeKeyword(post.keyword));
    return found
      ? toKeyword(found)
      : { keyword: post.keyword, searchVolume: null, keywordDifficulty: null };
  }
  const slugWords = new Set(words(post.slug));
  const titleWords = new Set(words(post.title));
  let best: { entry: SavedKeywordMetrics; score: number } | null = null;
  for (const entry of saved.values()) {
    if (entry.words.length < 2) continue;
    const inSlug = entry.words.every((word) => slugWords.has(word));
    const inTitle = entry.words.every((word) => titleWords.has(word));
    if (!inSlug && !inTitle) continue;
    // More words first, then a slug match, then more searches.
    const score =
      entry.words.length * 1e9 +
      (inSlug ? 1e8 : 0) +
      Math.min(entry.searchVolume ?? 0, 1e8 - 1);
    if (!best || score > best.score) best = { entry, score };
  }
  return best ? toKeyword(best.entry) : null;
}

function toKeyword(entry: SavedKeywordMetrics): ContentCalendarKeyword {
  return {
    keyword: entry.keyword,
    searchVolume: entry.searchVolume,
    keywordDifficulty: entry.keywordDifficulty,
  };
}

/** Encodes each segment of a slug, keeping its slashes. */
function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function getCalendar(input: {
  projectId: string;
  projectDomain: string | null;
}): Promise<ContentCalendarResult> {
  const plan = planSchema.parse(planJson);
  if (!sameSite(input.projectDomain, plan.domain)) {
    return { status: "other_site", planDomain: plan.domain };
  }

  const saved = await loadSavedKeywords(input.projectId);
  const today = todayIn(plan.timeZone);
  const posts: ContentCalendarPost[] = plan.posts.map((post) => {
    const status =
      post.status === "planned"
        ? "planned"
        : post.date <= today
          ? "posted"
          : "scheduled";
    return {
      slug: post.slug,
      title: post.title,
      date: post.date,
      status,
      liveUrl:
        status === "posted"
          ? plan.postUrl.replaceAll("{slug}", encodePath(post.slug))
          : null,
      keyword: matchKeyword(post, saved),
    };
  });
  posts.sort(
    (a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title),
  );

  return {
    status: "ok",
    domain: plan.domain,
    today,
    timeZone: plan.timeZone,
    posts,
  };
}

export const ContentCalendarService = { getCalendar } as const;
