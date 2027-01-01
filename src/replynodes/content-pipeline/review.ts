// The blog watcher's review, a pull request comment it writes:
//   <!-- blog-watcher -->
//   Review of commit <sha>: **pass**
//   - PASS name: note

import type { GithubComment } from "./github";
import type { PipelinePost } from "./schema";

const MARKER = "<!-- blog-watcher -->";
const HEADER_RE =
  /Review of commit `?([0-9a-f]{7,40})`?:\s*\*\*(pass|fail)\*\*/i;
const CHECK_RE = /^- (PASS|FAIL) ([\w-]+):[ \t]*(.*?)\r?$/gm;

const CHECK_LABEL: Record<string, string> = {
  facts_sourced: "Facts have sources",
  links_work: "Links work",
  one_soft_mention: "One soft product mention",
  answers_search: "Answers the search",
  no_cannibalization: "Doesn't compete with another post",
  reads_well: "Reads well",
};

function parseReview(body: string) {
  if (!body.includes(MARKER)) return null;
  const header = HEADER_RE.exec(body);
  if (!header) return null;
  return {
    sha: header[1].toLowerCase(),
    passed: header[2].toLowerCase() === "pass",
    checks: [...body.matchAll(CHECK_RE)].map(([, result, name, note]) => ({
      passed: result === "PASS",
      name: CHECK_LABEL[name] ?? name,
      note: note.slice(0, 2000),
    })),
  };
}

/**
 * The newest review from an account that can push to the repository: anyone
 * can comment on a public repository. `comments` come oldest first.
 */
export async function latestReview(
  comments: GithubComment[],
  headSha: string,
  canWrite: (login: string) => Promise<boolean | null>,
): Promise<NonNullable<PipelinePost["issue"]>["review"]> {
  const writers = new Map<string, boolean | null>();
  for (let index = comments.length - 1; index >= 0; index--) {
    const comment = comments[index];
    const review = parseReview(comment.body ?? "");
    const login = comment.user?.login;
    if (!review || !login) continue;
    if (!writers.has(login)) writers.set(login, await canWrite(login));
    const allowed = writers.get(login);
    if (allowed === null) return { status: "unverified" };
    if (!allowed) continue;
    return {
      status: "ok",
      author: login,
      at: comment.created_at,
      passed: review.passed,
      commit: review.sha.slice(0, 7),
      outdated: !headSha.toLowerCase().startsWith(review.sha),
      checks: review.checks,
    };
  }
  return null;
}
