# Content calendar plan upkeep

`content/calendar.json` is the replynodes.com publishing plan shown on the
Content Calendar page (see `docs/CONTENT_CALENDAR.md`). It is not synced from
the site repo.

- Whenever a blog post is merged into replynodes/replynodes-site, or a post's
  date changes there, the agent that merged it also opens a PR here that adds
  or updates the entry (date, slug, title, and the target keyword when known).
- Ideas with a date but no post yet go in with `"status": "planned"`.
- `src/server/features/content-calendar/plan.test.ts` checks the dates and
  slugs.
