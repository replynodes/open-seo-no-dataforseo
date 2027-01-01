import { chunk } from "remeda";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import {
  GSC_API_MAX_ROW_LIMIT,
  resolveDateRange,
} from "@/server/features/gsc/searchAnalytics";
import { GscService } from "@/server/features/gsc/services/GscService";
import { withGscConnection } from "@/server/features/gsc/services/searchPerformance";
import {
  countDrafts,
  latestPerSlug,
  latestRewrite,
  parseTopics,
  rankIdeas,
  readIssue,
  withPull,
  type PostIssue,
} from "./board";
import {
  connect,
  futureDate,
  liveUrlFor,
  savedKeywords,
  siteToday,
  type Project,
} from "./access";
import { BoardGithubError, type BoardGithub } from "./github";
import { getPerformance, getPost } from "./postDetail";
import { findPulls } from "./pulls";
import { listPublished, type Published } from "./published";
import type { PipelineBoard, PostCard, RewriteNote } from "./schema";
import { pageKey, sumRows } from "./stats";
import { ageNote, watchingOrder, withoutFiled } from "./watching";

// The Content Pipeline board: read-only, from GitHub issues and pull requests,
// saved keywords and Search Console. Nothing is stored and nothing is paid for.

const TOPICS_PATH = "content/strategy/seo-topics.yaml";
const REWRITES_DIR = "content/strategy/rewrites";
const DEFAULT_MAX_DRAFTS = 5;
const IDEAS_SHOWN = 50;
async function maxDrafts(): Promise<number> {
  const value = Number(await getOptionalEnvValue("BOARD_MAX_DRAFTS"));
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_MAX_DRAFTS;
}

/** 28-day stats of every page, by page key. */
async function pageStats(projectId: string) {
  try {
    const result = await withGscConnection(async () => {
      const { startDate, endDate } = resolveDateRange({
        dateRange: "last_28_days",
      });
      const pages = await GscService.getPerformance({
        projectId,
        type: "web",
        scope: "overall",
        startDate,
        endDate,
        dimensions: ["page"],
        rowLimit: GSC_API_MAX_ROW_LIMIT,
      });
      return { rows: pages.rows };
    });
    if (!result.connected) return { status: "not_connected" as const };
    const byPage = new Map<string | null, typeof result.rows>();
    for (const row of result.rows) {
      const key = pageKey(row.keys?.[0] ?? "");
      byPage.set(key, [...(byPage.get(key) ?? []), row]);
    }
    return { status: "ok" as const, byPage };
  } catch (error) {
    console.error("content-pipeline.search-console failed", error);
    return { status: "error" as const };
  }
}

async function rewriteNotes(github: BoardGithub, slugs: string[]) {
  const files = new Set(await github.listFiles(REWRITES_DIR));
  const notes = new Map<string, RewriteNote>();
  const wanted = slugs.filter((slug) => files.has(`${slug}.json`));
  // A Worker opens at most six connections at once.
  for (const batch of chunk(wanted, 6)) {
    await Promise.all(
      batch.map(async (slug) => {
        const text = await github.readFile(`${REWRITES_DIR}/${slug}.json`);
        const note = text ? latestRewrite(text) : null;
        if (note) notes.set(slug, note);
      }),
    );
  }
  return notes;
}

type Card = Omit<
  PostCard,
  "liveUrl" | "scheduledFor" | "ageNote" | "stats" | "rewrite" | "slugUnknown"
>;

/** What the date, the rewrite note and Search Console add to a card. */
function finishCard(
  card: Card,
  notes: Map<string, RewriteNote>,
  stats: Awaited<ReturnType<typeof pageStats>>,
): PostCard {
  const live = card.column === "watching";
  const scheduledFor = live ? futureDate(card.publishedOn) : null;
  const liveUrl = live ? liveUrlFor(card.slug, scheduledFor) : null;
  const key = liveUrl ? pageKey(liveUrl) : null;
  const numbers =
    key && stats.status === "ok" ? sumRows(stats.byPage.get(key) ?? []) : null;
  const rewrite = (live && card.slug && notes.get(card.slug)) || null;
  return {
    ...card,
    scheduledFor,
    liveUrl,
    stats: numbers,
    rewrite,
    ageNote: numbers
      ? ageNote({
          publishedOn: card.publishedOn,
          rewrittenOn: rewrite?.date ?? null,
          views: numbers.views,
          today: siteToday(),
        })
      : null,
    slugUnknown: live && !card.slug,
  };
}

function issueCard(
  issue: PostIssue & { column: PostCard["column"] },
  published: Published[],
): Card {
  return {
    number: issue.number,
    slug: issue.slug,
    title: issue.title,
    column: issue.column,
    state: issue.state,
    smallKind: issue.smallKind,
    keyword: issue.keyword,
    briefUnreadable: issue.brief === null,
    publishedOn:
      published.find((post) => post.slug === issue.slug)?.date ?? null,
    check: issue.check,
  };
}

function publishedCard(post: Published): Card {
  return {
    number: null,
    slug: post.slug,
    title: post.title,
    column: "watching",
    state: null,
    smallKind: null,
    keyword: null,
    briefUnreadable: false,
    publishedOn: post.date,
    check: null,
  };
}

const hasColumn = (
  issue: PostIssue,
): issue is PostIssue & { column: PostCard["column"] } => issue.column !== null;

async function loadBoard(project: Project): Promise<PipelineBoard> {
  const connection = await connect(project);
  if (!connection.ok) return connection.why;
  const { github, repo } = connection;

  try {
    const [rawIssues, topicsFile, saved, published] = await Promise.all([
      github.listPostIssues(),
      github.readFile(TOPICS_PATH),
      savedKeywords(project.projectId),
      listPublished(github),
    ]);
    const read = rawIssues.map(readIssue);
    const pulls = await findPulls(
      github,
      repo,
      read
        .filter(
          (issue) =>
            !issue.slug &&
            !issue.smallKind &&
            (issue.column === "watching" || issue.column === "approval"),
        )
        .map((issue) => issue.number),
    );
    const issues = read.map((issue) =>
      withPull(issue, pulls.get(issue.number)),
    );
    const open = issues.filter(
      (issue) => issue.open && issue.column !== "watching",
    );
    // A post being rewritten has one card: its open issue's. A stopped
    // rewrite leaves the live post where it was.
    const active = open.filter((issue) => issue.state !== "stopped");
    const rewriting = new Set(active.flatMap((issue) => issue.slug ?? []));
    const live = latestPerSlug(
      issues.filter((issue) => issue.column === "watching"),
    ).filter((issue) => !issue.slug || !rewriting.has(issue.slug));
    const filed = [...open, ...live].filter(hasColumn);
    const unfiled = withoutFiled(published, [...active, ...live]);
    const slugs = [...live, ...unfiled].flatMap((post) => post.slug ?? []);
    const [notes, stats] = await Promise.all([
      rewriteNotes(github, [...new Set(slugs)]),
      pageStats(project.projectId),
    ]);

    const posts = [
      ...filed.map((issue) => issueCard(issue, published)),
      ...unfiled.map(publishedCard),
    ].map((card) => finishCard(card, notes, stats));
    posts.sort((a, b) =>
      // Open issues keep GitHub's order, newest first.
      a.column === "watching" && b.column === "watching"
        ? watchingOrder(a, b)
        : 0,
    );

    const topics = topicsFile === null ? undefined : parseTopics(topicsFile);
    const ideas = rankIdeas({
      saved,
      topics: topics?.approved ?? [],
      published: topics?.published ?? [],
      posts: [
        ...issues.filter((issue) => issue.column),
        ...published.map((post) => ({ ...post, keyword: null })),
      ],
    });

    return {
      status: "ok",
      ideas: ideas.slice(0, IDEAS_SHOWN),
      ideaTotal: ideas.length,
      posts,
      drafts: countDrafts(issues),
      maxDrafts: await maxDrafts(),
      searchConsole: stats.status,
      topicsUnreadable: topics === null,
    };
  } catch (error) {
    if (error instanceof BoardGithubError) {
      return { status: "github_error", message: error.message };
    }
    throw error;
  }
}

export const ContentPipelineService = {
  loadBoard,
  getPost,
  getPerformance,
} as const;
