import { resolveDateRange } from "@/server/features/gsc/searchAnalytics";
import { GscService } from "@/server/features/gsc/services/GscService";
import { withGscConnection } from "@/server/features/gsc/services/searchPerformance";
import { normalizeKeyword } from "@/shared/keyword-text";
import { liveUrlFor, futureDate, savedKeywords, type Project } from "./access";
import { countDrafts, toSlug } from "./board";
import {
  BoardGithubError,
  BoardUnknownError,
  type BoardGithub,
} from "./github";
import { maxDrafts, rankAllIdeas, readPostIssues, TOPICS_PATH } from "./issues";
import { findPublished, listPublished } from "./published";
import { latestReview } from "./review";
import { findOpenPull } from "./pulls";
import { LINK_RE, type ActionForm, type ActionResult } from "./schema";
import { refuse, withGithub } from "./session";
import { sumRows } from "./stats";

// Write a post, plan a rewrite, ask for changes and check again.

/** One lock for both buttons that open an issue, so limits hold. */
const CREATE = "create";

type Typed = {
  linkTo: string[];
  volume?: number;
  difficulty?: number;
  keyword?: string;
};

type Issues = Awaited<ReturnType<typeof readPostIssues>>;

async function draftLimit(issues: Issues) {
  const [drafts, max] = [countDrafts(issues), await maxDrafts()];
  return drafts >= max
    ? `You're at the draft limit: ${drafts} of ${max} drafts. Finish one first.`
    : null;
}

const openWith = (issues: Issues, match: (issue: Issues[number]) => boolean) =>
  issues.find((issue) => issue.open && match(issue));

const sameKeyword = (keyword: string) => (issue: { keyword: string | null }) =>
  issue.keyword !== null &&
  normalizeKeyword(issue.keyword) === normalizeKeyword(keyword);

/** An idea's keyword and numbers, or why it can't become a post. */
async function lookUpIdea(
  github: BoardGithub,
  repo: string,
  projectId: string,
  keyword: string,
) {
  const [issues, topicsFile, saved, published] = await Promise.all([
    readPostIssues(github, repo),
    github.readFile(TOPICS_PATH),
    savedKeywords(projectId),
    listPublished(github),
  ]);
  const open = openWith(issues, sameKeyword(keyword));
  if (open) return refuse(`#${open.number} is already open for this keyword.`);
  const limit = await draftLimit(issues);
  if (limit) return refuse(limit);
  const idea = rankAllIdeas({
    saved,
    topicsFile,
    issues,
    published,
  }).ideas.find(
    (entry) => normalizeKeyword(entry.keyword) === normalizeKeyword(keyword),
  );
  if (!idea) return refuse("This keyword isn't in Ideas any more.");
  return {
    ok: true as const,
    keyword: idea.keyword,
    volume: idea.searchVolume,
    difficulty: idea.keywordDifficulty,
  };
}

/** A live post's keyword and numbers, or why it can't be rewritten. */
async function lookUpPost(
  github: BoardGithub,
  repo: string,
  projectId: string,
  ref: number | string,
) {
  const issues = await readPostIssues(github, repo);
  const issue =
    typeof ref === "number"
      ? issues.find((entry) => entry.number === ref)
      : undefined;
  if (typeof ref === "number" && issue?.column !== "watching") {
    return refuse("This post isn't live.");
  }
  const slug = toSlug(typeof ref === "string" ? ref : issue?.slug);
  const post = slug ? await findPublished(github, slug) : null;
  const liveUrl = post ? liveUrlFor(slug, futureDate(post.date)) : null;
  // The watcher takes slugs of lowercase words, up to 80 characters.
  if (!slug || !liveUrl || slug !== slug.toLowerCase() || slug.length > 80) {
    return refuse("This post isn't live, or its address can't be used.");
  }
  const open = openWith(
    issues,
    (entry) =>
      entry.slug === slug &&
      entry.column !== "watching" &&
      entry.state !== "stopped",
  );
  if (open) return refuse(`#${open.number} is already open for this post.`);
  const limit = await draftLimit(issues);
  if (limit) return refuse(limit);

  const [topicsFile, saved] = await Promise.all([
    github.readFile(TOPICS_PATH),
    savedKeywords(projectId),
  ]);
  const keyword =
    issues.find((entry) => entry.slug === slug && entry.keyword)?.keyword ??
    rankAllIdeas({
      saved,
      topicsFile,
      issues,
      published: [],
    }).topics?.published.find((topic) => topic.slug === slug)?.keyword ??
    null;
  const metrics = keyword
    ? saved.find((row) => sameKeyword(keyword)(row))
    : undefined;
  return {
    ok: true as const,
    slug,
    liveUrl,
    keyword,
    volume: metrics?.searchVolume ?? null,
    difficulty: metrics?.keywordDifficulty ?? null,
  };
}

export function actionForm(
  project: Project,
  target: { keyword: string } | { ref: number | string },
): Promise<ActionForm> {
  return withGithub(project, null, async (github, repo) => {
    const found =
      "keyword" in target
        ? await lookUpIdea(github, repo, project.projectId, target.keyword)
        : await lookUpPost(github, repo, project.projectId, target.ref);
    if (!found.ok) return found;
    const { keyword, volume, difficulty } = found;
    return { ok: true, keyword, volume, difficulty };
  });
}

/** The brief's shared keys; a message names the one still missing. */
function briefFields(
  found: {
    keyword: string | null;
    volume: number | null;
    difficulty: number | null;
  },
  typed: Typed,
) {
  const keyword = found.keyword ?? typed.keyword;
  const volume = found.volume ?? typed.volume;
  const difficulty = found.difficulty ?? typed.difficulty;
  if (!keyword || volume === undefined || difficulty === undefined) {
    return refuse("Give the keyword, search volume and difficulty.");
  }
  if (keyword.length > 120 || !typed.linkTo.every((p) => LINK_RE.test(p))) {
    return refuse("The keyword or a link is not in a usable form.");
  }
  return {
    ok: true as const,
    fields: {
      keyword,
      volume: Math.round(volume),
      difficulty,
      ranking_now: [],
      link_to: typed.linkTo,
    },
  };
}

async function openPostIssue(
  github: BoardGithub,
  kind: "new" | "rewrite",
  title: string,
  fields: Record<string, unknown>,
): Promise<ActionResult> {
  const id = crypto.randomUUID().slice(0, 8);
  const brief = {
    version: 1,
    request_id: `board-${kind}-${Date.now().toString(36)}-${id}`,
    kind,
    ...fields,
  };
  const body = `\`\`\`json\n${JSON.stringify(brief, null, 2)}\n\`\`\`\n`;
  const labels = ["post", "post:queued"];
  const created = await github.createIssue(title, body, labels);
  // GitHub drops labels it won't let the token set, without an error.
  const set = new Set(created.labels.map((label) => label.name));
  return labels.every((label) => set.has(label))
    ? { ok: true, message: `Issue #${created.number} is queued.` }
    : refuse(
        `Issue #${created.number} was created, but its labels were not set. Add post and post:queued on GitHub.`,
      );
}

export function writePost(
  project: Project,
  input: Typed & { keyword: string },
): Promise<ActionResult> {
  return withGithub(project, CREATE, async (github, repo) => {
    const found = await lookUpIdea(
      github,
      repo,
      project.projectId,
      input.keyword,
    );
    if (!found.ok) return found;
    const brief = briefFields(found, input);
    if (!brief.ok) return brief;
    return openPostIssue(github, "new", found.keyword, brief.fields);
  });
}

/** The last 28 days of one page, for the rewrite's "before". */
async function numbersBefore(projectId: string, liveUrl: string) {
  const { startDate, endDate } = resolveDateRange({
    dateRange: "last_28_days",
  });
  try {
    const result = await withGscConnection(async () => {
      const page = await GscService.getPerformance({
        projectId,
        type: "web",
        scope: "overall",
        startDate,
        endDate,
        dimensions: ["date"],
        filters: [
          {
            dimension: "page",
            operator: "contains",
            expression: new URL(liveUrl).pathname,
          },
        ],
        rowLimit: 100,
      });
      return { rows: page.rows };
    });
    if (!result.connected) return null;
    const { views, clicks, position } = sumRows(result.rows);
    return {
      views,
      clicks,
      position: Math.round((position ?? 0) * 100) / 100,
      from: startDate,
      to: endDate,
    };
  } catch (error) {
    console.error("content-pipeline.search-console failed", error);
    return null;
  }
}

export function planRewrite(
  project: Project,
  input: Typed & { ref: number | string; reason: string },
): Promise<ActionResult> {
  return withGithub(project, CREATE, async (github, repo) => {
    const found = await lookUpPost(github, repo, project.projectId, input.ref);
    if (!found.ok) return found;
    const brief = briefFields(found, input);
    if (!brief.ok) return brief;
    const before = await numbersBefore(project.projectId, found.liveUrl);
    if (!before) {
      return refuse(
        "Nothing was changed. Search Console didn't give this post's numbers, which a rewrite records.",
      );
    }
    return openPostIssue(github, "rewrite", `Rewrite: ${found.slug}`, {
      ...brief.fields,
      slug: found.slug,
      reason: input.reason,
      before,
    });
  });
}

export function askForChanges(
  project: Project,
  input: { issueNumber: number; note: string },
): Promise<ActionResult> {
  const { issueNumber, note } = input;
  return withGithub(project, `#${issueNumber}`, async (github, repo) => {
    const issue = (await readPostIssues(github, repo)).find(
      (entry) => entry.number === issueNumber,
    );
    if (!issue?.open || issue.column !== "approval") {
      return refuse("This post isn't waiting for your approval.");
    }
    if (issue.smallKind) {
      return refuse(
        "The watcher makes no changes to a small fix or your own edit. Change it on GitHub.",
      );
    }
    const pull = (await findOpenPull(github, repo, issueNumber))?.number;
    if (!pull) return refuse("This post has no open pull request.");
    const head = (await github.getPull(pull))?.head.sha ?? "";
    const review = await latestReview(
      await github.listComments(pull),
      head,
      (login) => github.canWrite(login),
    );
    // The watcher gives up on a branch holding commits it didn't make.
    if (review?.status === "ok" && review.outdated) {
      return refuse(
        "Nothing was changed. The branch has a commit made after the review, so the watcher would stop. Approve it, or change it on GitHub.",
      );
    }
    // A comment must not pass for the watcher's review.
    await github.comment(pull, note.replaceAll("<!--", "<! --"));
    try {
      await github.addLabel(issueNumber, "post:changes");
    } catch (error) {
      if (!(error instanceof BoardGithubError)) throw error;
      const added =
        error instanceof BoardUnknownError ? "may not be" : "was NOT";
      return refuse(
        `Your note is on pull request #${pull}, but post:changes ${added} added. Add it on GitHub. ${error.message}`,
      );
    }
    return {
      ok: true,
      message: `Changes asked on pull request #${pull}.`,
    };
  });
}

export function checkAgain(
  project: Project,
  input: { issueNumber: number },
): Promise<ActionResult> {
  const { issueNumber } = input;
  return withGithub(project, `#${issueNumber}`, async (github, repo) => {
    const issue = (await readPostIssues(github, repo)).find(
      (entry) => entry.number === issueNumber,
    );
    if (issue?.check !== "problem") {
      return refuse("This post isn't marked Published with a problem.");
    }
    await github.addLabel(issueNumber, "post:check");
    return { ok: true, message: "The live page will be checked again." };
  });
}
