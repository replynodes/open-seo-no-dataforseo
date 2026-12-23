import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { KeywordResearchService } from "@/server/features/keywords/services/KeywordResearchService";
import {
  getOptionalEnvValue,
  isEveryAppServerAuthMode,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";
import { normalizeKeyword } from "@/shared/keyword-text";
import type {
  ContentCalendarKeyword,
  ContentCalendarPost,
  ContentCalendarResult,
} from "@/types/schemas/contentCalendar";

// The content calendar reads a site's posts straight from its GitHub repo: one
// Markdown/MDX file per post, with a `date` and a `status` in its frontmatter.
// A published post dated today or earlier counts as posted; a later date is
// scheduled. The repo, branch, folder, live URL and time zone are instance
// settings, so a self-hoster points it at their own site.

const GITHUB_GRAPHQL_URL = "https://api.github.com/graphql";
const REQUEST_TIMEOUT_MS = 15_000;
const POST_FILE_RE = /\.mdx?$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
const ISO_OFFSET_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

type CalendarConfig = {
  owner: string;
  name: string;
  branch: string;
  path: string;
  token: string;
  postUrl: string | null;
  timeZone: string;
};

/**
 * The instance's calendar settings. Self-hosted only: on hosted and Every App
 * deployments one repo would show to every workspace.
 */
async function loadConfig(): Promise<CalendarConfig | null> {
  if ((await isHostedServerAuthMode()) || (await isEveryAppServerAuthMode())) {
    return null;
  }
  const [repo, token, branch, path, postUrl, timeZone] = await Promise.all([
    getOptionalEnvValue("CONTENT_CALENDAR_GITHUB_REPO"),
    getOptionalEnvValue("CONTENT_CALENDAR_GITHUB_TOKEN"),
    getOptionalEnvValue("CONTENT_CALENDAR_GITHUB_BRANCH"),
    getOptionalEnvValue("CONTENT_CALENDAR_POSTS_PATH"),
    getOptionalEnvValue("CONTENT_CALENDAR_POST_URL"),
    getOptionalEnvValue("CONTENT_CALENDAR_TIME_ZONE"),
  ]);
  const [owner, name, ...rest] = (repo ?? "").trim().split("/");
  if (!owner || !name || rest.length > 0 || !token) return null;
  return {
    owner,
    name,
    token,
    branch: branch?.trim() || "main",
    path: (path?.trim() || "content/blog").replace(/^\/+|\/+$/g, ""),
    postUrl: postUrl?.trim() || null,
    timeZone: validTimeZone(timeZone?.trim()) ?? "UTC",
  };
}

function validTimeZone(timeZone: string | undefined): string | null {
  if (!timeZone) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions()
      .timeZone;
  } catch {
    return null;
  }
}

/** The day `now` falls on in `timeZone`, YYYY-MM-DD ("en-CA" formats it so). */
function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

const treeResponseSchema = z.object({
  errors: z.array(z.object({ type: z.string().optional() })).optional(),
  data: z
    .object({
      repository: z
        .object({
          object: z
            .object({
              entries: z
                .array(
                  z.object({
                    name: z.string(),
                    type: z.string(),
                    object: z
                      .object({ text: z.string().nullable().optional() })
                      .nullable()
                      .optional(),
                  }),
                )
                .optional(),
            })
            .nullable(),
        })
        .nullable(),
    })
    .nullable()
    .optional(),
});

type PostFile = { name: string; text: string };

type FetchResult =
  | { ok: true; files: PostFile[] }
  | { ok: false; reason: "unauthorized" | "not_found" | "unavailable" };

// One GraphQL call returns every file in the folder with its text, instead of
// one REST request per post.
const TREE_QUERY = `query ($owner: String!, $name: String!, $expression: String!) {
  repository(owner: $owner, name: $name) {
    object(expression: $expression) {
      ... on Tree {
        entries {
          name
          type
          object { ... on Blob { text } }
        }
      }
    }
  }
}`;

async function fetchPostFiles(config: CalendarConfig): Promise<FetchResult> {
  let response: Response;
  try {
    response = await fetch(GITHUB_GRAPHQL_URL, {
      method: "POST",
      headers: {
        Authorization: `bearer ${config.token}`,
        "Content-Type": "application/json",
        "User-Agent": "OpenSEO",
      },
      body: JSON.stringify({
        query: TREE_QUERY,
        variables: {
          owner: config.owner,
          name: config.name,
          expression: `${config.branch}:${config.path}`,
        },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    console.warn("[content-calendar] GitHub request failed", error);
    return { ok: false, reason: "unavailable" };
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, reason: "unauthorized" };
  }
  if (!response.ok) {
    console.warn(`[content-calendar] GitHub answered ${response.status}`);
    return { ok: false, reason: "unavailable" };
  }
  const parsed = treeResponseSchema.safeParse(await response.json());
  if (!parsed.success) return { ok: false, reason: "unavailable" };
  // GitHub answers 200 with `errors` for rate limits and its own failures. A
  // repo the token can't see is NOT_FOUND, the same as a missing one.
  const errors = parsed.data.errors ?? [];
  const repository = parsed.data.data?.repository;
  if (
    errors.some((error) => error.type !== "NOT_FOUND") ||
    repository === undefined
  ) {
    console.warn("[content-calendar] GitHub GraphQL errors", errors);
    return { ok: false, reason: "unavailable" };
  }
  // A missing branch or folder leaves `object` null.
  const tree = repository?.object;
  if (!tree?.entries) return { ok: false, reason: "not_found" };
  return {
    ok: true,
    files: tree.entries.flatMap((entry) =>
      entry.type === "blob" &&
      POST_FILE_RE.test(entry.name) &&
      typeof entry.object?.text === "string"
        ? [{ name: entry.name, text: entry.object.text }]
        : [],
    ),
  };
}

const frontmatterSchema = z.object({
  title: z.string().optional(),
  seoTitle: z.string().optional(),
  slug: z.string().optional(),
  date: z.string(),
  status: z.string().optional(),
  keyword: z.string().optional(),
  targetKeyword: z.string().optional(),
});

type ParsedPost = {
  slug: string;
  title: string;
  seoTitle: string | null;
  date: string;
  status: string | null;
  keyword: string | null;
  fileName: string;
};

/**
 * The post's day in `timeZone`: a plain YYYY-MM-DD as written, or the day an
 * ISO date-time falls on there.
 */
function postDay(date: string, timeZone: string): string | null {
  const trimmed = date.trim();
  if (DATE_RE.test(trimmed)) return trimmed;
  // A date-time without an offset is already local to the site.
  if (!ISO_OFFSET_RE.test(trimmed)) {
    return LOCAL_DATE_TIME_RE.test(trimmed) ? trimmed.slice(0, 10) : null;
  }
  const time = Date.parse(trimmed);
  return Number.isNaN(time) ? null : todayIn(timeZone, new Date(time));
}

function parsePost(file: PostFile, timeZone: string): ParsedPost | null {
  const match = FRONTMATTER_RE.exec(file.text);
  if (!match) return null;
  let raw: unknown;
  try {
    raw = parseYaml(match[1]);
  } catch {
    return null;
  }
  const result = frontmatterSchema.safeParse(raw);
  if (!result.success) return null;
  const front = result.data;
  const date = postDay(front.date, timeZone);
  if (!date) return null;
  const slug = front.slug?.trim() || file.name.replace(POST_FILE_RE, "");
  return {
    slug,
    title: front.title?.trim() || slug,
    seoTitle: front.seoTitle?.trim() || null,
    date,
    status: front.status?.trim().toLowerCase() ?? null,
    keyword: front.keyword?.trim() || front.targetKeyword?.trim() || null,
    fileName: file.name,
  };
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
 * The post's keyword: the one its frontmatter names, or else the longest saved
 * keyword (two words or more) whose every word is in the post's slug or
 * title. One-word keywords are too loose to guess from.
 */
function matchKeyword(
  post: ParsedPost,
  saved: Map<string, SavedKeywordMetrics>,
): ContentCalendarKeyword | null {
  if (post.keyword) {
    const found = saved.get(normalizeKeyword(post.keyword));
    return found
      ? toKeyword(found)
      : {
          keyword: post.keyword,
          searchVolume: null,
          keywordDifficulty: null,
        };
  }
  const slugWords = new Set(words(post.slug));
  const titleWords = new Set(words(`${post.title} ${post.seoTitle ?? ""}`));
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

/** Encodes each segment of a path, keeping its slashes. */
function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

function liveUrl(template: string | null, slug: string): string | null {
  if (!template) return null;
  return template.includes("{slug}")
    ? template.replaceAll("{slug}", encodePath(slug))
    : `${template.replace(/\/+$/, "")}/${encodePath(slug)}`;
}

async function getCalendar(input: {
  projectId: string;
}): Promise<ContentCalendarResult> {
  const config = await loadConfig();
  if (!config) return { status: "not_configured" };
  const repo = `${config.owner}/${config.name}`;

  const [fetched, saved] = await Promise.all([
    fetchPostFiles(config),
    loadSavedKeywords(input.projectId),
  ]);
  if (!fetched.ok) return { status: "error", reason: fetched.reason, repo };

  const today = todayIn(config.timeZone);
  const posts: ContentCalendarPost[] = [];
  for (const file of fetched.files) {
    const post = parsePost(file, config.timeZone);
    // Archived posts are off the site; anything else unknown is skipped too.
    if (!post) continue;
    const isDraft = post.status === "draft";
    if (!isDraft && post.status !== null && post.status !== "published") {
      continue;
    }
    const status = isDraft
      ? "draft"
      : post.date <= today
        ? "posted"
        : "scheduled";
    posts.push({
      slug: post.slug,
      title: post.title,
      date: post.date,
      status,
      liveUrl: status === "posted" ? liveUrl(config.postUrl, post.slug) : null,
      sourceUrl: `https://github.com/${repo}/blob/${encodePath(config.branch)}/${encodePath(`${config.path}/${post.fileName}`)}`,
      keyword: matchKeyword(post, saved),
    });
  }
  posts.sort(
    (a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title),
  );

  return {
    status: "ok",
    repo,
    branch: config.branch,
    path: config.path,
    today,
    timeZone: config.timeZone,
    posts,
  };
}

export const ContentCalendarService = { getCalendar } as const;
