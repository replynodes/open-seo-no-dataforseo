# Content Calendar

This fork adds a **Content Calendar** page under My Site. It shows a month of
blog posts, one entry per post on its date, marked **Posted**, **Scheduled** or
**Planned**. It is information only: nothing on the page publishes, schedules
or edits a post, and it needs no settings or tokens.

## Where the plan lives

The calendar reads `content/calendar.json` in this repo:

```json
{
  "domain": "replynodes.com",
  "postUrl": "https://replynodes.com/blog/{slug}/",
  "timeZone": "Asia/Ho_Chi_Minh",
  "posts": [
    {
      "date": "2026-12-27",
      "slug": "mcp-vs-cli",
      "title": "MCP vs CLI for AI Agents: When to Use Each",
      "keyword": "mcp vs cli"
    },
    {
      "date": "2027-01-05",
      "slug": "llm-grounding",
      "title": "LLM grounding",
      "status": "planned"
    }
  ]
}
```

- `domain` is the site the plan belongs to. Only projects for that site show
  the calendar.
- `date` is a day, `YYYY-MM-DD`, in `timeZone`. A post dated today or earlier
  shows as **Posted** and links to its live page (`postUrl` with `{slug}`). A
  later date shows as **Scheduled**.
- `"status": "planned"` marks an idea with a date but no post yet.
- `keyword` is optional. When it's set, the post shows that keyword's volume
  and difficulty from Saved Keywords. When it isn't, the calendar picks the
  longest saved keyword of two words or more whose every word is in the post's
  slug or title. Nothing is looked up or charged.

## Keeping it current

Update `content/calendar.json` whenever a post is merged into the site, or its
date changes, and deploy as usual. For ReplyNodes, Claude updates the file each
time it merges a blog post. A test checks that every entry has a real date and
a unique slug.
