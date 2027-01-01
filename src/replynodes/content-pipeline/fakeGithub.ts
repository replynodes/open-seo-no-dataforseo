import { z } from "zod";

// A small in-memory GitHub for the tests of the buttons. Not used by the app.

type Issue = {
  number: number;
  title: string;
  body: string;
  state: "open" | "closed";
  labels: string[];
};
type Pull = { number: number; ref: string; sha: string; repo: string };
type Comment = { body: string; user: { login: string } };

/** What the app's writes send. */
const sentSchema = z.object({
  title: z.string().optional(),
  body: z.string().optional(),
  labels: z.array(z.string()).optional(),
  sha: z.string().optional(),
  branch: z.string().optional(),
  content: z.string().optional(),
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const toBase64 = (text: string) => Buffer.from(text).toString("base64");

export function fakeGithub(repo: string) {
  let commits = 0;
  const nextSha = () => `abc000${(++commits).toString().padStart(2, "0")}`;

  const state = {
    issues: [] as Issue[],
    pulls: [] as Pull[],
    comments: {} as Record<number, Comment[]>,
    /** Files by commit; "main" is the default branch. */
    files: { main: {} } as Record<string, Record<string, string>>,
    parents: {} as Record<string, string>,
    blog: [] as string[],
    checks: [] as { status: string; conclusion: string }[],
    readOnly: false,
    /** A changed file GitHub gives no diff for. */
    noPatch: false,
    /** A request that answers with an error. */
    failing: null as string | null,
    writes: [] as string[],
    merged: null as { number: number; sha: string } | null,

    addIssue(
      number: number,
      labels: string[],
      options: { kind?: string; closed?: boolean } = {},
    ) {
      const brief = {
        version: 1,
        kind: options.kind ?? "new",
        keyword: `keyword ${number}`,
      };
      state.issues.push({
        number,
        title: `Post ${number}`,
        body: `\`\`\`json\n${JSON.stringify(brief)}\n\`\`\``,
        state: options.closed ? "closed" : "open",
        labels: ["post", ...labels],
      });
    },
    addPull(
      number: number,
      ref: string,
      files: Record<string, string>,
      from = repo,
    ) {
      const sha = nextSha();
      state.files[sha] = files;
      state.pulls.push({ number, ref, sha, repo: from });
      state.comments[number] = [
        {
          user: { login: "watcher" },
          body: `<!-- blog-watcher -->\nReview of commit ${sha}: **pass**`,
        },
      ];
    },
    head: (number: number) =>
      state.pulls.find((pull) => pull.number === number)?.sha ?? "0000000",
    /** A new commit on a pull request's branch. */
    push(number: number, files: Record<string, string>) {
      const pull = state.pulls.find((entry) => entry.number === number);
      if (!pull) throw new Error("no such pull request");
      const sha = nextSha();
      state.parents[sha] = pull.sha;
      state.files[sha] = { ...state.files[pull.sha], ...files };
      pull.sha = sha;
      return sha;
    },
    fetch: async (input: string | URL, init: RequestInit = {}) =>
      handle(new URL(input), init),
  };

  const issueJson = (issue: Issue) => ({
    ...issue,
    labels: issue.labels.map((name) => ({ name })),
    created_at: "2026-01-01T00:00:00Z",
    html_url: `https://github.com/${repo}/issues/${issue.number}`,
  });
  const pullJson = (pull: Pull) => ({
    number: pull.number,
    title: "Post",
    html_url: `https://github.com/${repo}/pull/${pull.number}`,
    state: state.merged?.number === pull.number ? "closed" : "open",
    updated_at: "2026-01-01T00:00:00Z",
    head: { ref: pull.ref, sha: pull.sha, repo: { full_name: pull.repo } },
    base: { ref: "main" },
    mergeable_state: "clean",
  });
  const commitOf = (ref: string) =>
    state.files[ref]
      ? ref
      : (Object.keys(state.files).find((sha) => sha.startsWith(ref)) ??
        state.pulls.find((pull) => pull.ref === ref)?.sha ??
        ref);

  function get(path: string, url: URL, accept: string) {
    let match: RegExpExecArray | null;
    if (path === "") {
      return json({ permissions: { push: true }, allow_squash_merge: true });
    }
    if (path === "/issues") return json(state.issues.map(issueJson));
    if (path === "/pulls") return json(state.pulls.map(pullJson));
    if ((match = /^\/pulls\/(\d+)(\/files)?$/.exec(path))) {
      const pull = state.pulls.find((p) => p.number === Number(match?.[1]));
      if (!pull) return json({}, 404);
      if (!match[2]) return json(pullJson(pull));
      return json(
        Object.keys(state.files[pull.sha]).map((filename) => ({
          filename,
          status: "added",
          patch: state.noPatch ? null : "+text",
        })),
      );
    }
    if ((match = /^\/issues\/(\d+)\/comments$/.exec(path))) {
      return json(
        (state.comments[Number(match[1])] ?? []).map((comment) => ({
          ...comment,
          created_at: "2026-01-01T00:00:00Z",
        })),
      );
    }
    if (path.startsWith("/collaborators/")) {
      return json({ permission: "write" });
    }
    if (path.endsWith("/check-runs")) {
      return json({
        total_count: state.checks.length,
        check_runs: state.checks,
      });
    }
    if (path.endsWith("/status")) {
      return json({ state: "pending", total_count: 0 });
    }
    if ((match = /^\/compare\/(\w+)\.\.\.(\w+)$/.exec(path))) {
      const before = state.files[commitOf(match[1])];
      const after = state.files[commitOf(match[2])];
      return json({
        files: Object.keys(after)
          .filter((name) => after[name] !== before[name])
          .map((filename) => ({ filename })),
      });
    }
    if (path === "/contents/content/blog") {
      return json(
        state.blog.map((slug) => ({ name: `${slug}.mdx`, type: "file" })),
      );
    }
    const file = path.replace("/contents/", "");
    const ref = url.searchParams.get("ref") ?? "main";
    const text = state.files[commitOf(ref)]?.[file];
    if (text === undefined) return json({}, 404);
    return accept.includes("raw")
      ? new Response(text)
      : json({ sha: `blob-${file}`, content: toBase64(text) });
  }

  function change(
    method: string,
    path: string,
    body: z.infer<typeof sentSchema>,
  ) {
    let match;
    // The permission probes send an empty body.
    if (Object.keys(body).length === 0) {
      return json({ message: "no" }, state.readOnly ? 403 : 422);
    }
    const name = path.endsWith("/merge")
      ? "PUT merge"
      : path.endsWith("/labels")
        ? "POST /labels"
        : `${method} ${path}`;
    if (state.failing === name) return json({ message: "Refused" }, 405);
    state.writes.push(name);
    if (path === "/issues") {
      const number = state.issues.length + 100;
      const issue = {
        number,
        title: String(body.title),
        body: String(body.body),
        state: "open" as const,
        labels: body.labels ?? [],
      };
      state.issues.push(issue);
      return json(issueJson(issue), 201);
    }
    if ((match = /^\/issues\/(\d+)\/(comments|labels)$/.exec(path))) {
      const number = Number(match[1]);
      if (match[2] === "comments") {
        (state.comments[number] ??= []).push({
          user: { login: "owner" },
          body: String(body.body),
        });
      } else {
        state.issues
          .find((issue) => issue.number === number)
          ?.labels.push(...(body.labels ?? []));
      }
      return json({}, 201);
    }
    if ((match = /^\/pulls\/(\d+)\/merge$/.exec(path))) {
      const number = Number(match[1]);
      if (body.sha !== state.head(number)) {
        return json({ message: "Head branch was modified" }, 409);
      }
      state.merged = { number, sha: String(body.sha) };
      return json({ merged: true });
    }
    const pull = state.pulls.find((entry) => entry.ref === body.branch);
    if (!pull) return json({}, 404);
    const parent = pull.sha;
    const sha = state.push(pull.number, {
      [path.replace("/contents/", "")]: Buffer.from(
        String(body.content),
        "base64",
      ).toString(),
    });
    return json({ commit: { sha, parents: [{ sha: parent }] } });
  }

  function handle(url: URL, init: RequestInit) {
    const path = decodeURIComponent(url.pathname.replace(`/repos/${repo}`, ""));
    const method = init.method ?? "GET";
    const accept = new Headers(init.headers).get("accept") ?? "";
    return method === "GET"
      ? get(path, url, accept)
      : change(
          method,
          path,
          sentSchema.parse(
            JSON.parse(typeof init.body === "string" ? init.body : "{}"),
          ),
        );
  }

  return state;
}
export type FakeGithub = ReturnType<typeof fakeGithub>;
