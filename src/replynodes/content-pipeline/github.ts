import { z } from "zod";

// The only calls to GitHub. The token stays in the server; every response is
// untrusted and narrowed here. Only actions.ts and approve.ts write.

const API = "https://api.github.com";
const PER_PAGE = 100;

/** A message that is safe to show: it never carries the token or a body. */
export class BoardGithubError extends Error {}

/** A write GitHub didn't answer: it may or may not have happened. */
export class BoardUnknownError extends BoardGithubError {}

const UNKNOWN =
  "GitHub didn't answer, so it may or may not have happened. Check GitHub before pressing again.";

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

const repoSchema = z.object({
  permissions: z.object({ push: z.boolean() }).nullish(),
  allow_squash_merge: z.boolean().nullish(),
  allow_merge_commit: z.boolean().nullish(),
});
const pullDetailSchema = pullSchema.extend({
  base: z.object({ ref: z.string() }),
  mergeable_state: z.string().nullish(),
});
const pullFileSchema = z.object({
  filename: z.string(),
  status: z.string(),
  patch: z.string().nullish(),
});
const blobSchema = z.object({ sha: z.string(), content: z.string() });
const committedSchema = z.object({
  commit: z.object({
    sha: z.string(),
    parents: z.array(z.object({ sha: z.string() })),
  }),
});
const checkRunsSchema = z.object({
  total_count: z.number(),
  check_runs: z.array(
    z.object({ status: z.string(), conclusion: z.string().nullish() }),
  ),
});
const statusSchema = z.object({ state: z.string(), total_count: z.number() });
const compareSchema = z.object({
  files: z.array(z.object({ filename: z.string() })).nullish(),
});
const createdSchema = z.object({
  number: z.number().int(),
  labels: z.array(z.object({ name: z.string() })),
});
const messageSchema = z.object({ message: z.string() });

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

/** Base64 of UTF-8 text, the way the contents API speaks. */
const decode = (base64: string) =>
  new TextDecoder("utf-8", { ignoreBOM: true }).decode(
    Uint8Array.from(atob(base64.replaceAll("\n", "")), (c) => c.charCodeAt(0)),
  );
const encode = (text: string) => {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
};

const contentsPath = (path: string) =>
  `/contents/${path.split("/").map(encodeURIComponent).join("/")}`;

export function createBoardGithub(config: { repo: string; token: string }) {
  async function send(
    path: string,
    init: { method?: string; body?: unknown; accept?: string } = {},
  ) {
    try {
      return await fetch(`${API}/repos/${config.repo}${path}`, {
        method: init.method ?? "GET",
        headers: {
          accept: init.accept ?? "application/vnd.github+json",
          authorization: `Bearer ${config.token}`,
          "user-agent": "openseo-content-pipeline",
          "x-github-api-version": "2022-11-28",
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new BoardGithubError("GitHub could not be reached.");
    }
  }

  /** A write; the error says what GitHub said. */
  async function write<T>(
    method: "POST" | "PUT",
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const response = await send(path, { method, body }).catch(() => null);
    if (!response || response.status >= 500) {
      throw new BoardUnknownError(UNKNOWN);
    }
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const said = messageSchema.safeParse(data);
      throw new BoardGithubError(
        said.success
          ? `GitHub said: ${said.data.message.slice(0, 300)}`
          : errorMessage(response.status),
      );
    }
    // It went through, whatever became of the answer.
    const parsed = schema.safeParse(data);
    if (!parsed.success) throw new BoardUnknownError(UNKNOWN);
    return parsed.data;
  }

  /** Null for a 404. */
  async function request(path: string, accept?: string) {
    const response = await send(path, { accept });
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

  /** Null when the token may not read it. */
  async function optional<T>(path: string, schema: z.ZodType<T>) {
    const response = await send(path);
    if (response.status === 403 || response.status === 404) return null;
    if (!response.ok) {
      throw new BoardGithubError(errorMessage(response.status));
    }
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
    getRepo: () => json("", repoSchema),
    /**
     * Whether the token may POST here. GitHub checks the permission before the
     * body, so an empty one creates nothing: 422 means allowed.
     */
    async mayPost(path: "/git/refs" | "/issues" | "/pulls") {
      const response = await send(path, { method: "POST", body: {} });
      return response.status === 422 || response.status === 400;
    },
    getPull: (number: number) => json(`/pulls/${number}`, pullDetailSchema),
    listPullFiles: (number: number) =>
      list(`/pulls/${number}/files`, pullFileSchema, 1),
    /** A file's text and blob id on a branch or commit. */
    async readBlob(path: string, ref: string) {
      const blob = await json(
        `${contentsPath(path)}?ref=${encodeURIComponent(ref)}`,
        blobSchema,
      );
      return blob ? { sha: blob.sha, text: decode(blob.content) } : null;
    },
    checkRuns: (sha: string) =>
      optional(`/commits/${sha}/check-runs?per_page=100`, checkRunsSchema),
    combinedStatus: (sha: string) =>
      optional(`/commits/${sha}/status`, statusSchema),
    compare: (base: string, head: string) =>
      json(`/compare/${base}...${head}`, compareSchema),
    updateFile: (
      path: string,
      change: { branch: string; sha: string; message: string; text: string },
    ) =>
      write(
        "PUT",
        contentsPath(path),
        {
          branch: change.branch,
          sha: change.sha,
          message: change.message,
          content: encode(change.text),
        },
        committedSchema,
      ),
    merge: (number: number, sha: string, method: "squash" | "merge") =>
      write(
        "PUT",
        `/pulls/${number}/merge`,
        { sha, merge_method: method },
        z.unknown(),
      ),
    createIssue: (title: string, body: string, labels: string[]) =>
      write("POST", "/issues", { title, body, labels }, createdSchema),
    comment: (number: number, body: string) =>
      write("POST", `/issues/${number}/comments`, { body }, z.unknown()),
    addLabel: (number: number, label: string) =>
      write(
        "POST",
        `/issues/${number}/labels`,
        { labels: [label] },
        z.unknown(),
      ),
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
