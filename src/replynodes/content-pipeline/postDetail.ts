import { resolveDateRange } from "@/server/features/gsc/searchAnalytics";
import { previousPeriod } from "@/server/features/gsc/searchPerformanceReport";
import { GscService } from "@/server/features/gsc/services/GscService";
import { withGscConnection } from "@/server/features/gsc/services/searchPerformance";
import { normalizeKeyword } from "@/shared/keyword-text";
import { safeHttpUrl } from "@/shared/safe-url";
import { connect, liveUrlFor, savedKeywords, type Project } from "./access";
import { pullByIssue, readIssue, toIntent } from "./board";
import type { BoardGithub, GithubNote, GithubPull } from "./github";
import { findPostFile, readPostFile } from "./postText";
import type { PipelinePerformance, PipelinePost } from "./schema";
import { sumRows } from "./stats";

// What the side panel shows for one post.

const REVIEWS_SHOWN = 5;
/** Who may write text the board shows as a review. */
const MEMBERS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

/** A post issue of the board's repository, never any other issue. */
async function findPost(github: BoardGithub, issueNumber: number) {
  const issue = await github.getIssue(issueNumber);
  const isPost =
    issue &&
    !issue.pull_request &&
    issue.labels.some((label) => label.name.toLowerCase() === "post");
  return isPost ? { raw: issue, issue: readIssue(issue) } : null;
}

function reviewsFrom(notes: GithubNote[]): PipelinePost["reviews"] {
  const reviews = notes
    .filter((note) => MEMBERS.has(note.author_association) && note.body?.trim())
    .map((note) => ({
      author: note.user?.login ?? "unknown",
      at: note.submitted_at ?? note.created_at ?? "",
      verdict:
        note.state === "APPROVED"
          ? "Approved"
          : note.state === "CHANGES_REQUESTED"
            ? "Changes asked"
            : null,
      body: (note.body ?? "").slice(0, 20_000),
    }));
  reviews.sort((a, b) => b.at.localeCompare(a.at));
  return reviews.slice(0, REVIEWS_SHOWN);
}

const EVENT_LABEL: Record<string, string> = {
  closed: "Closed",
  reopened: "Reopened",
};

async function readPost(github: BoardGithub, pull: GithubPull, title: string) {
  const path = findPostFile(await github.listPullFiles(pull.number));
  if (!path) return null;
  const file = await github.readFile(path, pull.head.sha);
  return file === null ? null : readPostFile(file.slice(0, 200_000), title);
}

export async function getPost(
  project: Project & { issueNumber: number },
): Promise<PipelinePost | null> {
  const connection = await connect(project);
  if (!connection.ok) return null;
  const { github, repo } = connection;

  const found = await findPost(github, project.issueNumber);
  if (!found) return null;
  const { raw, issue } = found;

  const [pulls, events, saved] = await Promise.all([
    github.listPulls(),
    github.listEvents(issue.number),
    savedKeywords(project.projectId),
  ]);
  const pull = pullByIssue(pulls, repo).get(issue.number) ?? null;
  const [reviews, comments, post] = pull
    ? await Promise.all([
        github.listReviews(pull.number),
        github.listComments(pull.number),
        readPost(github, pull, issue.title),
      ])
    : [[], [], null];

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
    number: issue.number,
    title: issue.title,
    issueUrl: safeHttpUrl(raw.html_url) ?? "",
    column: issue.column,
    state: issue.state,
    keywords: issue.keyword
      ? [
          {
            keyword: issue.keyword,
            intent: toIntent(metrics?.intent),
            keywordDifficulty: metrics?.keywordDifficulty ?? null,
            searchVolume: metrics?.searchVolume ?? null,
          },
        ]
      : [],
    liveUrl: liveUrlFor(issue),
    pullRequest: pull
      ? {
          number: pull.number,
          url: safeHttpUrl(pull.html_url) ?? "",
          title: pull.title,
          state: pull.merged_at ? "merged" : pull.state,
        }
      : null,
    reviews: reviewsFrom([...reviews, ...comments]),
    history,
    post,
  };
}

export async function getPerformance(
  project: Project & { issueNumber: number },
): Promise<PipelinePerformance> {
  const connection = await connect(project);
  if (!connection.ok) return { status: "not_live" };
  const found = await findPost(connection.github, project.issueNumber);
  const liveUrl = found ? liveUrlFor(found.issue) : null;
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
