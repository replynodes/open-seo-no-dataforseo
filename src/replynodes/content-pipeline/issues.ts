import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import {
  parseTopics,
  rankIdeas,
  readIssue,
  withPull,
  type IdeaKeyword,
} from "./board";
import type { BoardGithub } from "./github";
import { findPulls } from "./pulls";
import type { Published } from "./published";

// What the board and its buttons both read.

export const TOPICS_PATH = "content/strategy/seo-topics.yaml";
const DEFAULT_MAX_DRAFTS = 5;

export async function maxDrafts(): Promise<number> {
  const value = Number(await getOptionalEnvValue("BOARD_MAX_DRAFTS"));
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_MAX_DRAFTS;
}

/** Every post issue, with what its pull request says. */
export async function readPostIssues(github: BoardGithub, repo: string) {
  const read = (await github.listPostIssues()).map(readIssue);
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
  return read.map((issue) => withPull(issue, pulls.get(issue.number)));
}

export function rankAllIdeas(input: {
  saved: IdeaKeyword[];
  topicsFile: string | null;
  issues: Awaited<ReturnType<typeof readPostIssues>>;
  published: Published[];
}) {
  const topics =
    input.topicsFile === null ? undefined : parseTopics(input.topicsFile);
  return {
    topics: topics ?? null,
    topicsUnreadable: topics === null,
    ideas: rankIdeas({
      saved: input.saved,
      topics: topics?.approved ?? [],
      published: topics?.published ?? [],
      posts: [
        ...input.issues.filter((issue) => issue.column),
        ...input.published.map((post) => ({ ...post, keyword: null })),
      ],
    }),
  };
}
