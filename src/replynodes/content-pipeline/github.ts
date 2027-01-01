import { z } from "zod";

// The only calls to GitHub, all reads. The token stays in the server; every
// response is untrusted and narrowed here.

const API = "https://api.github.com";
const PER_PAGE = 100;

/** A message that is safe to show: it never carries the token or a body. */
export class BoardGithubError extends Error {}

const issueSchema = z.object({
  number: z.number().int(),
  title: z.string(),
  body: z.string().nullish(),
  state: z.enum(["open", "closed"]),
  state_reason: z.string().nullish(),
  labels: z.array(z.object({ name: z.string() })),
  created_at: z.string(),
  html_url: z.string(),
  pull_request: z.unknown().optional(),
});
export type GithubIssue = z.infer<typeof issueSchema>;

const pullSchema = z.object({
  number: z.number().int(),
  title: z.string(),
  body: z.string().nullish(),
  html_url: z.string(),
  state: z.enum(["open", "closed"]),
  merged_at: z.string().nullish(),
  updated_at: z.string(),
  head: z.object({
    ref: z.string(),
    sha: z.string(),
    repo: z.object({ full_name: z.string() }).nullish(),
  }),
});
export type GithubPull = z.infer<typeof pullSchema>;

const commentSchema = z.object({
  user: z.object({ login: z.string() }).nullish(),
  body: z.string().nullish(),
  created_at: z.string(),
});
export type GithubComment = z.infer<typeof commentSchema>;

const eventSchema = z.object({
  event: z.string(),
  created_at: z.string(),
  label: z.object({ name: z.string() }).nullish(),
});

const permissionSchema = z.object({ permission: z.string() });
const entrySchema = z.object({ name: z.string(), type: z.string() });

function errorMessage(status: number): string {
  if (status === 401) return "GitHub rejected BOARD_GITHUB_TOKEN.";
  if (status === 403 || status === 429) {
    return "GitHub refused the request: the token lacks access or the rate limit is used up.";
  }
  if (status === 404) {
    return "GitHub found no repository in BOARD_GITHUB_REPO that the token can read.";
  }
  return `GitHub answered with an error (${status}).`;
}

const contentsPath = (path: string) =>
  `/contents/${path.split("/").map(encodeURIComponent).join("/")}`;

export function createBoardGithub(config: { repo: string; token: string }) {
  /** Null for a 404. */
  async function request(path: string, accept = "application/vnd.github+json") {
    let response: Response;
    try {
      response = await fetch(`${API}/repos/${config.repo}${path}`, {
        headers: {
          accept,
          authorization: `Bearer ${config.token}`,
          "user-agent": "openseo-content-pipeline",
          "x-github-api-version": "2022-11-28",
        },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new BoardGithubError("GitHub could not be reached.");
    }
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new BoardGithubError(errorMessage(response.status));
    }
    return response;
  }

  async function json<T>(
    path: string,
    schema: z.ZodType<T>,
  ): Promise<T | null> {
    const response = await request(path);
    if (!response) return null;
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) {
      throw new BoardGithubError("GitHub sent a response we could not read.");
    }
    return parsed.data;
  }

  /** A list, up to page `lastPage`. The repository must exist. */
  async function list<T>(
    path: string,
    item: z.ZodType<T>,
    lastPage: number,
    firstPage = 1,
  ) {
    const all: T[] = [];
    const join = path.includes("?") ? "&" : "?";
    for (let page = firstPage; page <= lastPage; page++) {
      const rows = await json(
        `${path}${join}per_page=${PER_PAGE}&page=${page}`,
        z.array(item),
      );
      if (!rows) throw new BoardGithubError(errorMessage(404));
      all.push(...rows);
      if (rows.length < PER_PAGE) break;
    }
    return all;
  }

  return {
    listPostIssues: async () =>
      (await list("/issues?labels=post&state=all", issueSchema, 3)).filter(
        (issue) => !issue.pull_request,
      ),
    getIssue: (number: number) => json(`/issues/${number}`, issueSchema),
    listPulls: (firstPage: number, lastPage: number) =>
      list(
        "/pulls?state=all&sort=updated&direction=desc",
        pullSchema,
        lastPage,
        firstPage,
      ),
    listComments: (issue: number) =>
      list(`/issues/${issue}/comments`, commentSchema, 3),
    /** Whether an account can push; null when GitHub won't tell the token. */
    async canWrite(login: string): Promise<boolean | null> {
      try {
        const found = await json(
          `/collaborators/${encodeURIComponent(login)}/permission`,
          permissionSchema,
        );
        return found ? ["admin", "write"].includes(found.permission) : false;
      } catch (error) {
        if (error instanceof BoardGithubError) return null;
        throw error;
      }
    },
    listEvents: (issue: number) =>
      list(`/issues/${issue}/events`, eventSchema, 1),
    /** File names in a directory; none when it is missing. */
    async listFiles(path: string): Promise<string[]> {
      const entries = await json(contentsPath(path), z.array(entrySchema));
      return (entries ?? [])
        .filter((entry) => entry.type === "file")
        .map((entry) => entry.name);
    },
    async readFile(path: string, ref?: string): Promise<string | null> {
      const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
      const response = await request(
        `${contentsPath(path)}${query}`,
        "application/vnd.github.raw+json",
      );
      return response ? response.text() : null;
    },
  };
}
export type BoardGithub = ReturnType<typeof createBoardGithub>;
