# Content Pipeline

A read-only board of the blog's posts, from idea to results: **Ideas**,
**Drafting**, **AI Review**, **Your Approval** and **Watching**. It reads GitHub
issues and pull requests, your saved keywords and Search Console. It writes
nothing and spends no credits.

It works on self-hosted deployments, in the project whose domain matches
`domain` in `content/calendar.json`.

## Settings

| Setting              | What it is                                                      |
| -------------------- | --------------------------------------------------------------- |
| `BOARD_GITHUB_REPO`  | `owner/name` of the repository with the post issues             |
| `BOARD_GITHUB_TOKEN` | A token that can read that repository's issues, pulls and files |
| `BOARD_MAX_DRAFTS`   | How many drafts at once the board counts against. Default 5     |

Use a fine-grained token limited to that one repository, with read-only
access to Contents, Issues and Pull requests.

## What the repository holds

**A post is an issue labelled `post`.** Its body has these lines:

```
Keyword: example keyword
Slug: example-post
```

Without a `Slug:` line a live post shows no numbers and no link. The issue's
state label places it:

| Label                                                          | Column        |
| -------------------------------------------------------------- | ------------- |
| `post:queued`, `post:drafting`, `post:changes`, `post:stopped` | Drafting      |
| `post:reviewing`, `post:recheck`                               | AI Review     |
| `post:ready`                                                   | Your Approval |
| Closed as completed                                            | Watching      |

- `kind:fix` or `kind:edit` marks a small fix or an owner edit. It doesn't
  count as a draft.
- On a closed issue, `check:problem` shows "Published with a problem" and
  `check:ok` shows that the check passed.

**Its pull request** is a branch of the same repository whose description says
`Closes #<issue number>`. Pull requests from forks are ignored. The post is the
first Markdown or MDX file it changes outside `content/strategy/`, with `title`
and `description` in its front matter. **The AI review** is the pull request's
reviews and comments by people with access to the repository.

**Approved topics** are in `content/strategy/seo-topics.yaml`:

```yaml
topics:
  - keyword: example keyword
    title: An example title
    status: approved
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
      "before": { "views": 100, "clicks": 4 }
    }
  ]
}
```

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
