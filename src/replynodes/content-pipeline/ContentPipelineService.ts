import { chunk } from "remeda";
import planJson from "../../../content/calendar.json";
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
} from "./board";
import { connect, liveUrlFor, savedKeywords, type Project } from "./access";
import { BoardGithubError, type BoardGithub } from "./github";
import { getPerformance, getPost } from "./postDetail";
import type { PipelineBoard, PostCard, RewriteNote } from "./schema";
import { pageKey, sumRows } from "./stats";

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

async function loadBoard(project: Project): Promise<PipelineBoard> {
  const connection = await connect(project);
  if (!connection.ok) return connection.why;
  const { github } = connection;

  try {
    const [rawIssues, topicsFile, saved] = await Promise.all([
      github.listPostIssues(),
      github.readFile(TOPICS_PATH),
      savedKeywords(project.projectId),
    ]);
    const issues = rawIssues.map(readIssue);
    const open = issues.filter((issue) => issue.open);
    const live = latestPerSlug(
      issues.filter((issue) => issue.column === "watching"),
    );
    const [notes, stats] = await Promise.all([
      rewriteNotes(
        github,
        live.flatMap((issue) => (issue.slug ? [issue.slug] : [])),
      ),
      pageStats(project.projectId),
    ]);

    const posts: PostCard[] = [...open, ...live].flatMap((issue) => {
      if (!issue.column) return [];
      const liveUrl = liveUrlFor(issue);
      const key = liveUrl ? pageKey(liveUrl) : null;
      return {
        number: issue.number,
        title: issue.title,
        column: issue.column,
        state: issue.state,
        smallKind: issue.smallKind,
        keyword: issue.keyword,
        liveUrl,
        check: issue.check,
        stats:
          key && stats.status === "ok"
            ? sumRows(stats.byPage.get(key) ?? [])
            : null,
        rewrite: (issue.slug && notes.get(issue.slug)) || null,
      };
    });

    const topics = topicsFile === null ? [] : parseTopics(topicsFile);
    const ideas = rankIdeas({
      saved,
      topics: topics ?? [],
      posts: [
        ...issues.filter((issue) => issue.column),
        ...planJson.posts.map((post) => ({
          title: post.title,
          slug: post.slug,
          keyword: "keyword" in post ? String(post.keyword) : null,
        })),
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
