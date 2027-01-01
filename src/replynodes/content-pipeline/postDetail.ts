import { resolveDateRange } from "@/server/features/gsc/searchAnalytics";
import { previousPeriod } from "@/server/features/gsc/searchPerformanceReport";
import { GscService } from "@/server/features/gsc/services/GscService";
import { withGscConnection } from "@/server/features/gsc/services/searchPerformance";
import { normalizeKeyword } from "@/shared/keyword-text";
import { safeHttpUrl } from "@/shared/safe-url";
import {
  connect,
  futureDate,
  liveUrlFor,
  savedKeywords,
  type Project,
} from "./access";
import { readIssue, toIntent, withPull, type PostIssue } from "./board";
import type { BoardGithub, GithubPull } from "./github";
import { postPath, readPostFile } from "./postText";
import { calendarPosts, findPublished } from "./published";
import { findPulls } from "./pulls";
import { latestReview } from "./review";
import type { PipelinePerformance, PipelinePost } from "./schema";
import { sumRows } from "./stats";

// What the side panel shows for one post.

/** A post issue of the board's repository, never any other issue. */
async function findPost(
  github: BoardGithub,
  repo: string,
  issueNumber: number,
) {
  const raw = await github.getIssue(issueNumber);
  const isPost =
    raw &&
    !raw.pull_request &&
    raw.labels.some((label) => label.name.toLowerCase() === "post");
  if (!isPost) return null;
  const read = readIssue(raw);
  const pulls = await findPulls(github, repo, read.slug ? [] : [raw.number]);
  const pull = pulls.get(raw.number);
  const issue = withPull(read, pull);
  const post = await readPost(github, issue, pull);
  const live = issue.column === "watching";
  const publishedOn = live
    ? (calendarPosts.find((entry) => entry.slug === issue.slug)?.date ??
      post?.date ??
      null)
    : null;
  const scheduledFor = futureDate(publishedOn);
  const liveUrl = live ? liveUrlFor(issue.slug, scheduledFor) : null;
  return {
    raw,
    issue,
    pull: pull ?? null,
    post,
    publishedOn,
    scheduledFor,
    liveUrl,
  };
}

/** A published post without an issue, by its checked slug. */
async function publishedPost(
  github: BoardGithub,
  slug: string,
): Promise<PipelinePost | null> {
  const found = await findPublished(github, slug);
  if (!found) return null;
  const scheduledFor = futureDate(found.date);
  return {
    title: found.title,
    liveUrl: liveUrlFor(found.slug, scheduledFor),
    scheduledFor,
    publishedOn: found.date,
    post: found.post,
    issue: null,
  };
}

/** The live text once merged, otherwise the pull request's. */
async function readPost(
  github: BoardGithub,
  issue: PostIssue,
  pull: GithubPull | undefined,
) {
  if (!issue.slug) return null;
  const path = postPath(issue.slug);
  let file = issue.column === "watching" ? await github.readFile(path) : null;
  if (file === null && pull) {
    file = await github.readFile(path, pull.head.sha);
  }
  return file === null
    ? null
    : readPostFile(file.slice(0, 200_000), issue.title);
}

const EVENT_LABEL: Record<string, string> = {
  closed: "Closed",
  reopened: "Reopened",
};

export async function getPost(
  project: Project & { ref: number | string },
): Promise<PipelinePost | null> {
  const connection = await connect(project);
  if (!connection.ok) return null;
  const { github, repo } = connection;

  if (typeof project.ref === "string") {
    return publishedPost(github, project.ref);
  }
  const found = await findPost(github, repo, project.ref);
  if (!found) return null;
  const { raw, issue, pull, post } = found;

  const [events, saved, comments] = await Promise.all([
    github.listEvents(issue.number),
    savedKeywords(project.projectId),
    pull ? github.listComments(pull.number) : [],
  ]);
  const review = pull
    ? await latestReview(comments, pull.head.sha, (login) =>
        github.canWrite(login),
      )
    : null;

  const history = [
    { at: raw.created_at, label: "Opened" },
    ...events.flatMap((event) => {
      const label = event.label?.name;
      if (event.event === "labeled" && label && /^(post|check):/.test(label)) {
        return { at: event.created_at, label };
      }
      const named = EVENT_LABEL[event.event];
      return named ? { at: event.created_at, label: named } : [];
    }),
  ];
  history.sort((a, b) => b.at.localeCompare(a.at));

  const keyword = issue.keyword ? normalizeKeyword(issue.keyword) : null;
  const metrics = saved.find(
    (row) => normalizeKeyword(row.keyword) === keyword,
  );

  return {
    title: issue.title,
    liveUrl: found.liveUrl,
    scheduledFor: found.scheduledFor,
    publishedOn: found.publishedOn,
    post,
    issue: {
      number: issue.number,
      url: safeHttpUrl(raw.html_url) ?? "",
      column: issue.column,
      state: issue.state,
      briefUnreadable: issue.brief === null,
      open: issue.open,
      check: issue.check,
      smallKind: issue.smallKind,
      keywords: issue.keyword
        ? [
            {
              keyword: issue.keyword,
              intent: toIntent(metrics?.intent),
              keywordDifficulty:
                metrics?.keywordDifficulty ?? issue.brief?.difficulty ?? null,
              searchVolume:
                metrics?.searchVolume ?? issue.brief?.volume ?? null,
            },
          ]
        : [],
      pullRequest: pull
        ? {
            number: pull.number,
            url: safeHttpUrl(pull.html_url) ?? "",
            title: pull.title,
            state: pull.merged_at ? "merged" : pull.state,
          }
        : null,
      review,
      history,
    },
  };
}

export async function getPerformance(
  project: Project & { ref: number | string },
): Promise<PipelinePerformance> {
  const connection = await connect(project);
  if (!connection.ok) return { status: "not_live" };
  const { github, repo } = connection;
  const found =
    typeof project.ref === "string"
      ? await publishedPost(github, project.ref)
      : await findPost(github, repo, project.ref);
  const liveUrl = found?.liveUrl;
  if (!liveUrl) return { status: "not_live" };

  const { startDate, endDate } = resolveDateRange({
    dateRange: "last_28_days",
  });
  const prev = previousPeriod(startDate, endDate);
  const page = {
    projectId: project.projectId,
    type: "web" as const,
    scope: "overall" as const,
    filters: [
      {
        dimension: "page" as const,
        operator: "contains" as const,
        // The path ends in "/", so a longer slug doesn't match.
        expression: new URL(liveUrl).pathname,
      },
    ],
    rowLimit: 100,
  };

  try {
    const result = await withGscConnection(async () => {
      const [current, previous, queries] = await Promise.all([
        GscService.getPerformance({
          ...page,
          startDate,
          endDate,
          dimensions: ["date"],
        }),
        GscService.getPerformance({
          ...page,
          startDate: prev.startDate,
          endDate: prev.endDate,
          dimensions: ["date"],
        }),
        GscService.getPerformance({
          ...page,
          startDate,
          endDate,
          dimensions: ["query"],
        }),
      ]);
      return {
        current: current.rows,
        previous: previous.rows,
        queries: queries.rows,
      };
    });
    if (!result.connected) return { status: "not_connected" };
    const queries = [...result.queries];
    queries.sort(
      (a, b) => b.clicks - a.clicks || b.impressions - a.impressions,
    );
    return {
      status: "ok",
      current: sumRows(result.current),
      previous: sumRows(result.previous),
      daily: result.current.map((row) => ({
        date: row.keys?.[0] ?? "",
        views: row.impressions,
        clicks: row.clicks,
      })),
      queries: queries.slice(0, 10).map((row) => ({
        query: row.keys?.[0] ?? "",
        views: row.impressions,
        clicks: row.clicks,
        position: row.position ?? 0,
      })),
    };
  } catch (error) {
    console.error("content-pipeline.search-console failed", error);
    return { status: "error" };
  }
}
