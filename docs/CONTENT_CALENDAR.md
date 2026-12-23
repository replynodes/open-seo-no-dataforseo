# Content Calendar

This fork adds a **Content Calendar** page under My Site. It shows a month of
blog posts, one entry per post on its date, marked **Posted** or
**Scheduled**. It reads the posts straight from the site's GitHub repo, so it
needs no publishing tool of its own.

## How posts are read

The calendar reads every `.md` and `.mdx` file in one folder of the repo, with
a single GitHub API call per page load. Each file needs frontmatter with a
`date`:

```yaml
---
title: "Cloudflare 403 Forbidden: Why Your Scraper Gets Blocked"
date: "2026-12-16"
status: "published"
---
```

- `date` is a day, `YYYY-MM-DD`, in the calendar's time zone.
- `status: "published"` (or no `status`) dated today or earlier is **Posted**.
  A later date is **Scheduled**. The calendar doesn't know when your site last
  deployed, so a post shows as posted from its date on.
- `status: "draft"` shows as **Draft**. Any other status, such as `archived`,
  is left out.
- `slug` is optional and defaults to the file name.
- `keyword` (or `targetKeyword`) is optional. When it's set, the post shows that
  keyword's volume and difficulty from Saved Keywords. When it isn't, the
  calendar picks the longest saved keyword of two words or more whose every
  word is in the post's slug or title. Nothing is looked up or charged.

Posted posts link to the live page; scheduled posts and drafts link to their
file on GitHub.

## Turn it on

Set these on a self-hosted deployment and restart:

```
CONTENT_CALENDAR_GITHUB_REPO=owner/name
CONTENT_CALENDAR_GITHUB_TOKEN=<GitHub token>
```

The token needs read access to the repo's contents. A fine-grained personal
access token limited to that repo, with **Contents: Read-only**, is enough.

Optional:

| Variable                         | Default        | What it does                                                                                                               |
| -------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `CONTENT_CALENDAR_GITHUB_BRANCH` | `main`         | The branch to read.                                                                                                        |
| `CONTENT_CALENDAR_POSTS_PATH`    | `content/blog` | The folder that holds the posts.                                                                                           |
| `CONTENT_CALENDAR_POST_URL`      | none           | A post's live URL, with `{slug}`, like `https://example.com/blog/{slug}/`. Without `{slug}`, the slug is added to the end. |
| `CONTENT_CALENDAR_TIME_ZONE`     | `UTC`          | The time zone of post dates, like `Asia/Ho_Chi_Minh`.                                                                      |

The settings apply to every project on the instance. Without a repo and token,
the page explains how to set it up.
