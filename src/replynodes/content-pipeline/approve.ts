import { siteToday, type Project } from "./access";
import {
  BoardGithubError,
  BoardUnknownError,
  type BoardGithub,
} from "./github";
import { setDate, withoutDates } from "./frontMatter";
import { readPostIssues } from "./issues";
import { postPath } from "./postText";
import { findOpenPull } from "./pulls";
import { latestReview } from "./review";
import type { ActionResult, Approval } from "./schema";
import { refuse, withGithub } from "./session";

// "Approve and schedule": the only thing in this app that merges.

const PASSING = new Set(["success", "neutral", "skipped"]);

/** The pull request waiting for approval, at the commit on screen. */
async function waitingPost(
  github: BoardGithub,
  repo: string,
  issueNumber: number,
) {
  const issue = (await readPostIssues(github, repo)).find(
    (entry) => entry.number === issueNumber,
  );
  if (!issue?.open || issue.column !== "approval") {
    return refuse("This post isn't waiting for your approval.");
  }
  if (!issue.brief) return refuse("The brief can't be read.");
  const open = await findOpenPull(github, repo, issueNumber);
  const pull = open ? await github.getPull(open.number) : null;
  const settings = await github.getRepo();
  if (!pull || pull.state !== "open" || !issue.slug || !settings) {
    return refuse("This post has no open pull request.");
  }
  if (pull.base.ref !== "main") {
    return refuse("The pull request doesn't go to main.");
  }
  return {
    ok: true as const,
    isNew: issue.brief.kind === "new",
    // The watcher posts no review of a small fix: the owner is the reviewer.
    needsReview: issue.brief.kind !== "fix",
    pull,
    path: postPath(issue.slug),
    method: settings.allow_squash_merge
      ? ("squash" as const)
      : ("merge" as const),
  };
}

type Waiting = Extract<Awaited<ReturnType<typeof waitingPost>>, { ok: true }>;

/**
 * Why the branch is not what was reviewed. Date lines alone may differ: that
 * is an approval whose merge did not go through.
 */
async function movedSinceReview(github: BoardGithub, found: Waiting) {
  if (!found.needsReview) return null;
  const { pull, path } = found;
  const head = pull.head.sha;
  const review = await latestReview(
    await github.listComments(pull.number),
    head,
    (login) => github.canWrite(login),
  );
  if (!review) return "There's no AI review of this post yet.";
  if (review.status !== "ok") {
    return "GitHub wouldn't say whether the reviewer can write to the repository.";
  }
  if (!review.outdated) return null;
  const [diff, before, after] = await Promise.all([
    github.compare(review.commit, head),
    github.readBlob(path, review.commit),
    github.readBlob(path, head),
  ]);
  const onlyDates =
    diff?.files?.length === 1 &&
    diff.files[0].filename === path &&
    before !== null &&
    after !== null &&
    withoutDates(before.text) === withoutDates(after.text);
  return onlyDates ? null : "The branch has changed since the review.";
}

/** Why the checks don't allow a merge. */
async function checksRefusal(github: BoardGithub, found: Waiting) {
  const { pull } = found;
  const [runs, status] = await Promise.all([
    github.checkRuns(pull.head.sha),
    github.combinedStatus(pull.head.sha),
  ]);
  if (pull.mergeable_state === "dirty") {
    return "The branch has a conflict with main.";
  }
  const failing =
    pull.mergeable_state === "unstable" ||
    runs?.check_runs.some(
      (run) => run.status !== "completed" || !PASSING.has(run.conclusion ?? ""),
    ) ||
    (status && status.total_count > 0 && status.state !== "success");
  if (failing) return "Checks have failed or are still running.";
  const unread = !runs || runs.total_count > runs.check_runs.length;
  return unread && pull.mergeable_state !== "clean"
    ? "The checks couldn't be read, so nothing is merged. Give the token read access to Checks."
    : null;
}

/**
 * Every changed file with its whole diff. Nothing merges that couldn't be
 * shown, so a file GitHub gives no diff for is a refusal.
 */
async function changedFiles(github: BoardGithub, found: Waiting) {
  const files = await github.listPullFiles(found.pull.number);
  if (files.length >= 100) {
    return refuse("Too many files to show. Merge it on GitHub.");
  }
  const shown = files.flatMap((file) =>
    file.patch
      ? { path: file.filename, status: file.status, patch: file.patch }
      : [],
  );
  return shown.length === files.length
    ? { ok: true as const, files: shown }
    : refuse("A change is too large to show here. Merge it on GitHub.");
}

export function approval(
  project: Project,
  input: { issueNumber: number },
): Promise<Approval> {
  return withGithub(project, null, async (github, repo) => {
    const found = await waitingPost(github, repo, input.issueNumber);
    if (!found.ok) return found;
    const moved = await movedSinceReview(github, found);
    if (moved) return refuse(moved);
    const [changed, file] = await Promise.all([
      changedFiles(github, found),
      github.readBlob(found.path, found.pull.head.sha),
    ]);
    if (!file) return refuse(`${found.path} isn't on the branch.`);
    if (!changed.ok) return changed;
    const written = /^date:\s*["']?(\d{4}-\d{2}-\d{2})/m.exec(file.text)?.[1];
    const today = siteToday();
    return {
      ok: true,
      isNew: found.isNew,
      head: found.pull.head.sha,
      date: written && written > today ? written : today,
      today,
      files: changed.files,
    };
  });
}

/** Writes the date on the branch; the new head, or why it stopped. */
async function commitDate(github: BoardGithub, found: Waiting, date: string) {
  const { pull, path, isNew } = found;
  const head = pull.head.sha;
  const file = await github.readBlob(path, head);
  if (!file) return refuse(`Nothing was changed. ${path} isn't on the branch.`);
  const field = isNew ? "date" : "lastModified";
  const text = setDate(file.text, field, date);
  if (text === null) {
    return refuse("Nothing was changed. The post has no date line.");
  }
  if (text === file.text) return { ok: true as const, head };
  const { commit } = await github.updateFile(path, {
    branch: pull.head.ref,
    sha: file.sha,
    message: `Set ${field} to ${date}`,
    text,
  });
  if (commit.parents[0]?.sha !== head) {
    return refuse(
      `The branch moved while approving. ${field} was set in commit ${commit.sha.slice(0, 7)}, but nothing was merged.`,
    );
  }
  return { ok: true as const, head: commit.sha };
}

export function approve(
  project: Project,
  input: { issueNumber: number; date?: string; seenHead: string },
): Promise<ActionResult> {
  const { issueNumber, seenHead } = input;
  return withGithub(project, `#${issueNumber}`, async (github, repo) => {
    const found = await waitingPost(github, repo, issueNumber);
    if (!found.ok) return found;
    if (found.pull.head.sha !== seenHead) {
      return refuse(
        "Nothing was changed. The branch moved since you looked. Reopen the post.",
      );
    }
    const refusal =
      (await movedSinceReview(github, found)) ??
      (await checksRefusal(github, found));
    if (refusal) return refuse(`Nothing was changed. ${refusal}`);
    const changed = await changedFiles(github, found);
    if (!changed.ok) return refuse(`Nothing was changed. ${changed.message}`);

    const today = siteToday();
    const date = found.isNew ? input.date : today;
    const real = date && new Date(`${date}T00:00:00Z`);
    if (
      !date ||
      !real ||
      Number.isNaN(real.getTime()) ||
      real.toISOString().slice(0, 10) !== date ||
      date < today
    ) {
      return refuse("Nothing was changed. Pick today or a later date.");
    }

    const committed = await commitDate(github, found, date);
    if (!committed.ok) return committed;
    try {
      await github.merge(found.pull.number, committed.head, found.method);
    } catch (error) {
      if (!(error instanceof BoardGithubError)) throw error;
      const dated =
        committed.head === seenHead
          ? "The date was already right."
          : "The date is set on the branch.";
      const merged =
        error instanceof BoardUnknownError
          ? "may or may not be merged"
          : "was NOT merged";
      return refuse(
        `${dated} Pull request #${found.pull.number} ${merged}. ${error.message}`,
      );
    }
    return {
      ok: true,
      message: `Merged pull request #${found.pull.number}${found.isNew ? `, dated ${date}` : ""}.`,
    };
  });
}
