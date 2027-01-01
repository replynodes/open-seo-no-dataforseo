import { pullByIssue } from "./board";
import type { BoardGithub } from "./github";

const FIRST_PAGES = 2;
const LAST_PAGE = 10;

/**
 * The pull request of each issue, from the newest 200. A post whose slug only
 * its branch names is looked for further back, up to 1,000.
 */
export async function findPulls(
  github: BoardGithub,
  repo: string,
  needed: number[],
) {
  const newest = await github.listPulls(1, FIRST_PAGES);
  let found = pullByIssue(newest, repo);
  if (
    newest.length === FIRST_PAGES * 100 &&
    needed.some((number) => !found.has(number))
  ) {
    const older = await github.listPulls(FIRST_PAGES + 1, LAST_PAGE);
    found = pullByIssue([...newest, ...older], repo);
  }
  return found;
}

/** The open pull request on the issue's post/ branch, in this repository. */
export async function findOpenPull(
  github: BoardGithub,
  repo: string,
  issueNumber: number,
) {
  const pull = (await findPulls(github, repo, [issueNumber])).get(issueNumber);
  return pull?.state === "open" ? pull : null;
}
