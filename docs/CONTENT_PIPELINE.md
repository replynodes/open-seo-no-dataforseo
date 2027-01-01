# Content Pipeline

A board of the blog's posts, from idea to results: **Ideas**,
**Drafting**, **AI Review**, **Your Approval** and **Watching**. It reads GitHub
issues and pull requests, your saved keywords and Search Console. It stores
nothing and spends no credits. Its [buttons](#the-buttons) write to that one
GitHub repository.

It works on self-hosted deployments, in the project whose domain matches
`domain` in `content/calendar.json`.

## Settings

| Setting              | What it is                                                  |
| -------------------- | ----------------------------------------------------------- |
| `BOARD_GITHUB_REPO`  | `owner/name` of the repository with the post issues         |
| `BOARD_GITHUB_TOKEN` | A token for that one repository (see below)                 |
| `BOARD_MAX_DRAFTS`   | How many drafts at once the board counts against. Default 5 |

Use a fine-grained token limited to that one repository, with **read and
write** access to Contents, Issues and Pull requests. Read access to Checks is
optional; without it, an approval needs GitHub to report the pull request as
clean. A read-only token still shows the board, with the buttons hidden and the
reason above it.

The blog watcher only acts on labels set by the accounts it allows, so the
token's account has to be one of them.

## The buttons

They show to members who may work on the project. Every press is checked again
on the server, which takes an issue number, slug or keyword and what you typed,
and reads the rest from GitHub.

| Button               | Where                           | What it does                                                     |
| -------------------- | ------------------------------- | ---------------------------------------------------------------- |
| Approve keyword      | An idea                         | Opens the brief's form. Nothing is saved until "Write post".     |
| Write post           | An idea                         | Creates an issue with the brief, labelled `post`, `post:queued`. |
| Plan a rewrite       | A live post                     | Same, with kind `rewrite`, your reason and the last 28 days.     |
| Approve and schedule | Your Approval                   | Sets the date on the branch, then merges that commit.            |
| Ask for changes      | Your Approval                   | Comments on the pull request, then adds `post:changes`.          |
| Check again          | A post published with a problem | Adds `post:check`.                                               |

- **One issue per keyword:** "Write post" is refused while an issue for the
  keyword is open. "Plan a rewrite" is refused while one is open for the post.
- **Draft limit:** both are off at `BOARD_MAX_DRAFTS` drafts.
- **Approving** shows the diff first. A new post takes the date you pick; a
  rewrite or edit keeps its date and gets `lastModified`. Nothing else in the
  file changes. It is refused if the branch has changed since the AI review,
  if checks fail or are still running, or if there is no review. It is the only
  thing that merges. It is also refused when a change is too large to show. A
  small fix has no AI review: you are the reviewer. A fix or your own edit has no "Ask for changes", which the watcher only takes for new posts and rewrites.
- **Half-done presses** say what was and wasn't done. If the date was set but
  the merge failed, pressing again finishes it; "Ask for changes" no longer
  works on that branch, because the watcher stops at commits it didn't make.

## What the repository holds

**A post is an issue labelled `post`.** Its body has exactly one fenced `json`
block, the brief. Text outside it is ignored.

```json
{
  "version": 1,
  "kind": "new",
  "keyword": "example keyword",
  "volume": 100,
  "difficulty": 20
}
```

`kind` is `new`, `rewrite`, `edit` or `fix`. A rewrite adds `slug`. An `edit` or
`fix` doesn't count as a draft. If the block can't be read, the card shows the
issue title and "Brief can't be read".

The issue's state label places it:

| Label                                                          | Column        |
| -------------------------------------------------------------- | ------------- |
| `post:queued`, `post:drafting`, `post:changes`, `post:stopped` | Drafting      |
| `post:reviewing`, `post:recheck`                               | AI Review     |
| `post:ready`                                                   | Your Approval |
| Closed as completed                                            | Watching      |

On a closed issue, `check:problem` shows "Published with a problem" and
`check:ok` shows that the check passed.

**Its pull request** is the branch `post/<issue number>-<slug>` in the same
repository. Pull requests from forks are ignored. Once it is merged the post is
approved: it shows under Watching, even with the issue still open.

**The post** is `content/blog/<slug>.mdx`, with `title`, `description` and
`date` (`YYYY-MM-DD`) in its front matter. A date after today means scheduled:
no live link, no numbers.

**Published posts without an issue** are shown too. They are the posts in this
repository's `content/calendar.json`, plus the files in `content/blog/` it
doesn't list. A file with `status: draft` is left out. There is one card per
slug, and a post with an issue keeps its issue card. The publish date is the
calendar's, or the file's. While a post has an open rewrite issue, only that
issue's card shows.

**The AI review** is the newest pull request comment holding
`<!-- blog-watcher -->` from an account that can write to the repository:

```
<!-- blog-watcher -->
Review of commit abc1234: **pass**
- PASS facts_sourced: note
- FAIL reads_well: note
```

**Topics** are in `content/strategy/seo-topics.yaml`. An `approved` topic is an
idea; a `published` one marks its keywords as covered.

```yaml
version: 1
topics:
  - primary_query: example keyword
    secondary_queries: [another keyword]
    working_title: An example title
    state: approved
```

**Rewrite notes** are in `content/strategy/rewrites/<slug>.json`:

```json
{
  "slug": "example-post",
  "rewrites": [
    {
      "date": "2026-01-15",
      "issue": 12,
      "why": "Clicks fell.",
      "changed": "New title and examples.",
      "before": {
        "views": 100,
        "clicks": 4,
        "position": 12.5,
        "from": "2025-12-15",
        "to": "2026-01-11"
      }
    }
  ]
}
```

## The board

Watching lists problems first, then the most viewed, and shows 10 until "Show
all". A post with no views says "First numbers in about 3 days" for its first
21 days. Any other post published or rewritten in the last 21 days says it is
too early to judge.

Every card opens a side panel. The board refreshes every 5 minutes while the
page is visible.

A post's slug comes from its brief or its pull request's branch. The newest 200
pull requests are read, and up to 1,000 when an older post still needs one. A
live post with no slug says so on its card.

## What the numbers mean

- **Views** are Search Console impressions: how often the page showed in Google
  search. Views, clicks and position cover the last 28 days.
- **Ideas** are ordered buyer keywords (commercial or transactional intent)
  first, then lower difficulty, then more searches. "Already covered" means all
  of a keyword's words are in an existing post's slug or title.

## Safety

Text from GitHub is shown as plain Markdown. MDX is not run, raw HTML is
skipped, only `http` and `https` links work, and images load from
replynodes.com only. The token stays on the server.
