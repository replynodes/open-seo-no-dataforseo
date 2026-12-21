# Web research on ReplyNodes

OpenSEO's MCP web research tools call Context.dev by default. In this fork you
can run five of them on [ReplyNodes](https://replynodes.com) instead, with your
own key.

## Turn it on

Set one variable on a self-hosted deployment and restart:

```
REPLYNODES_API_KEY=<your ReplyNodes API key>
```

`REPLYNODES_API_URL` is optional and defaults to `https://api.replynodes.com`.
It is ignored on hosted and Every App deployments, which keep their own
providers. When both keys are set, ReplyNodes wins for the five tools below.

## What runs on ReplyNodes

| Tool          | ReplyNodes endpoint         | Notes                                                                                                                                   |
| ------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Web search    | `GET /v1/web/search`        | `includeDomains` and `excludeDomains` become `site:` terms. `country` is ignored. With content, the top 5 results are read as Markdown. |
| Page scrape   | `GET /v1/webcontext/scrape` | Markdown only. `query`, `parser`, `jsonSchema`, `screenshot` and `includeHtml` are refused with a clear message. No SEO tag summary.    |
| Site map      | `GET /v1/webcontext/map`    | URLs only (no titles). `search`, `urlRegex` and subdomain filters apply after the call, to the returned list.                           |
| Site crawl    | `GET /v1/webcontext/crawl`  | `maxPages` up to 25, `maxDepth` clamped to 1–3.                                                                                         |
| Brand profile | `GET /v1/brand/retrieve`    | By domain only. Industry, employees, location, email and phone are empty.                                                               |

## What stays on Context.dev

Needs `CONTEXT_API_KEY`, or is unavailable without it: JavaScript rendering in
site audits, company search, people search and enrich, news search, styleguide
and the web research agent. ReplyNodes has no equivalent for these.

## Cost and limits

Calls are billed by ReplyNodes at its own prices (scrape 3 credits, map and
brand 5 credits). OpenSEO's cost estimates do not include them.

The response shapes follow ReplyNodes' public contract at
`https://api.replynodes.com/v1/capabilities`. Run a search, scrape, map, crawl
and brand call once against your key after enabling it.
