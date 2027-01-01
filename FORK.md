# This fork

A fork of [OpenSEO](https://github.com/every-app/open-seo), last updated to
**v0.1.38**. Our code lives in `src/replynodes/`. OpenSEO's own files carry
only small hooks, each marked `replynodes:`, so updates clash as little as
possible.

## What is ours

| Folder                             | What it does                                                                                                                                              |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/replynodes/content-calendar/` | Content Calendar page, read from `content/calendar.json` ([docs](docs/CONTENT_CALENDAR.md))                                                               |
| `src/replynodes/fix-queue/`        | Fix Queue page of pages to work on next, from Search Console                                                                                              |
| `src/replynodes/content-pipeline/` | Content Pipeline board of posts, from GitHub issues and Search Console, with buttons that write to that one repository ([docs](docs/CONTENT_PIPELINE.md)) |
| `src/replynodes/openrouter/`       | AI Visibility answers through OpenRouter ([docs](docs/OPENROUTER_TRACKING.md))                                                                            |
| `src/replynodes/web-research/`     | Five web research tools on ReplyNodes ([docs](docs/REPLYNODES_WEB_RESEARCH.md))                                                                           |
| `src/replynodes/treg/`             | Costs that treg leaves out of its responses                                                                                                               |
| `src/replynodes/nav.ts`            | Our three sidebar items                                                                                                                                   |
| `src/replynodes/styles.css`        | Styles for our pages                                                                                                                                      |
| `src/replynodes/env.d.ts`          | Types for our settings                                                                                                                                    |

Also ours: the routes `src/routes/_app/p/$projectId/fix-queue.tsx` and
`calendar.tsx` and `pipeline.tsx`, `content/calendar.json`, the docs linked above and
`docs/maintainers/content-calendar-plan.md`.

## Hooks in OpenSEO's files

Paths under `ai-visibility/` are in `src/server/features/ai-visibility/`.

| File                                                    | Hook                                          | Why                                          |
| ------------------------------------------------------- | --------------------------------------------- | -------------------------------------------- |
| `src/client/navigation/items.ts`                        | Three sidebar items                           | Menu entries for our pages                   |
| `src/client/styles/app.css`                             | Imports `replynodes/styles.css`               | Styles for our pages                         |
| `src/server/lib/context/web-research.ts`                | Wraps five tools in `onReplynodes`            | Runs them on ReplyNodes when its key is set  |
| `src/server/lib/dataforseo/treg.ts`                     | Remembers treg responses and fills their cost | Billing needs a cost that treg can leave out |
| `ai-visibility/providers/search.ts`                     | `modelAsk` picks who answers a model batch    | OpenRouter calls, logged under `openrouter.` |
| `ai-visibility/services/aiVisibilityCollection.ts`      | Which engines go in model batches             | OpenRouter has no queued scraper             |
| `ai-visibility/services/aiVisibilityCost.ts`            | Warnings under the cost estimate              | OpenRouter bills at its own prices           |
| `ai-visibility/services/aiVisibilityRuns.ts`            | Provider check before a run                   | A run is allowed without DataForSEO          |
| `ai-visibility/services/aiVisibilitySchedule.ts`        | Provider check before scheduling              | Same, for schedules                          |
| `ai-visibility/services/aiVisibilityState.ts`           | Whether a provider is configured              | Same, for the page                           |
| `ai-visibility/services/aiVisibilityCollection.test.ts` | Two more settings in a mock                   | The collection hook reads them               |
| `deploy/alchemy/alchemy.run.ts`                         | Our settings                                  | Passed to a Cloudflare deploy                |
| `deploy/standalone/compose.yaml`                        | Our settings                                  | Passed to the Docker container               |
| `deploy/standalone/.env.example`                        | Our settings                                  | Shows what can be set                        |
| `scripts/celld/runtime/configure.mjs`                   | Our settings                                  | Allowed into the standalone app              |
| `README.md`                                             | Fork notice at the top                        | Says this is an unofficial fork              |

`src/routeTree.gen.ts` also differs. The build generates it from the routes.

## What we changed on purpose

- AI Visibility for ChatGPT, Gemini, Claude and Perplexity can run on an
  OpenRouter key, on self-hosted deployments only.
- Search, scrape, map, crawl and brand can run on a ReplyNodes key, on
  self-hosted deployments only.
- When treg reports no cost for a task, each task of the call gets an equal
  share of treg's charge, or zero without one. A task rejected from a charged
  batch counts as charged, so it is not sent and paid for again.
- Fix Queue, Content Calendar and the Content Pipeline board only read, so
  read-only members can open them. The board's buttons need work access.
- The Content Pipeline shows on self-hosted deployments only, in the project of
  the site in `content/calendar.json`.

## Update to a new OpenSEO release

1. Start a branch from `main`.
2. Fetch the release tag and merge it:

   ```sh
   git remote add upstream https://github.com/every-app/open-seo
   git fetch upstream tag vX.Y.Z
   git merge vX.Y.Z
   ```

3. Resolve conflicts. Take upstream's version of a file, then put back its
   hook from the table above. `git grep "replynodes:"` lists the hooks.
4. Run the checks:

   ```sh
   pnpm install --frozen-lockfile
   pnpm run ci:check
   pnpm run test:ci
   pnpm vite build
   pnpm build:standalone && pnpm test:standalone:gateway
   ```

5. Update the version at the top of this file, and list what still differs with
   `git diff --stat vX.Y.Z`.
6. Merge the pull request with **Create a merge commit**. A squash loses the
   link to upstream, and the next update clashes again.

New database migrations in a release are applied by the next deploy. Reverting
the code does not undo them, so back up first.
