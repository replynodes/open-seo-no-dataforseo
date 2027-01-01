import { z } from "zod";
import {
  clip,
  hostOf,
  publicDomain,
  publicUrl,
} from "@/server/lib/context/metered-call";
import type { ScrapePageInput } from "@/server/lib/context/scrape-page";
import type {
  CrawlWebsiteInput,
  MapWebsiteInput,
  SearchWebInput,
} from "@/server/lib/context/web-research";
import { AppError } from "@/server/lib/errors";
import {
  parseReplynodes,
  replynodesGet,
} from "@/replynodes/web-research/client";

// The web research tools on ReplyNodes. The response shapes follow
// https://api.replynodes.com/v1/capabilities. Each function returns what its
// Context.dev twin returns, so the MCP tools don't know which one ran.

const SEARCH_HIGHLIGHT_CHARS = 1_200;
const SEARCH_CONTENT_CHARS = 3_000;
const SEARCH_CONTENT_PAGES = 5;
const CRAWL_PAGE_CHARS = 1_500;
const CRAWL_MAX_PAGES = 25;
const MAP_MAX_ROWS = 500;

const TIME_RANGE = {
  last_24_hours: "day",
  last_week: "week",
  last_month: "month",
  last_year: "year",
} as const;

const searchSchema = z.object({
  data: z.array(
    z.object({
      title: z.string().nullish(),
      snippet: z.string().nullish(),
      url: z.string(),
    }),
  ),
});

const scrapeSchema = z.object({
  url: z.string().nullish(),
  title: z.string().nullish(),
  markdown: z.string().nullish(),
  truncated: z.boolean().nullish(),
});

const mapSchema = z.object({
  url: z.string().nullish(),
  urls: z.array(z.string()),
});

const crawlSchema = z.object({
  pages: z.array(
    z.object({
      url: z.string(),
      depth: z.number().nullish(),
      title: z.string().nullish(),
      markdown: z.string().nullish(),
      error: z.string().nullish(),
      metadata: z.object({ description: z.string().nullish() }).nullish(),
    }),
  ),
});

const brandSchema = z.object({
  domain: z.string().nullish(),
  name: z.string().nullish(),
  description: z.string().nullish(),
  primary_logo: z.string().nullish(),
  logos: z
    .array(z.object({ kind: z.string().nullish(), url: z.string() }))
    .nullish(),
  colors: z.array(z.object({ hex: z.string().nullish() })).nullish(),
  social_links: z.array(z.string()).nullish(),
});

function searchQuery(input: SearchWebInput): string {
  const include = (input.includeDomains ?? []).map((d) => `site:${d}`);
  const exclude = (input.excludeDomains ?? []).map((d) => `-site:${d}`);
  return [
    input.query,
    include.length > 1 ? `(${include.join(" OR ")})` : include[0],
    ...exclude,
  ]
    .filter(Boolean)
    .join(" ");
}

async function scrapeMarkdown(url: string, maxChars: number) {
  const data = parseReplynodes(
    "/v1/webcontext/scrape",
    scrapeSchema,
    await replynodesGet("/v1/webcontext/scrape", {
      url,
      max_chars: String(maxChars),
    }),
  );
  return data;
}

export async function searchWeb(input: SearchWebInput) {
  const data = parseReplynodes(
    "/v1/web/search",
    z.object({ data: searchSchema.shape.data }),
    await replynodesGet("/v1/web/search", {
      q: searchQuery(input),
      limit: String(input.numResults),
      time_range: input.freshness ? TIME_RANGE[input.freshness] : undefined,
    }),
  );
  const rows = data.data.slice(0, input.numResults);
  const content = input.includeContent
    ? await Promise.all(
        rows.map(async (row, index) => {
          if (index >= SEARCH_CONTENT_PAGES) return "";
          try {
            const page = await scrapeMarkdown(
              row.url,
              SEARCH_CONTENT_CHARS * 2,
            );
            return clip(page.markdown ?? "", SEARCH_CONTENT_CHARS).text;
          } catch {
            return "";
          }
        }),
      )
    : [];
  return {
    results: rows.map((row, index) => ({
      rank: index + 1,
      title: row.title ?? "",
      url: row.url,
      domain: hostOf(row.url),
      description: clip(row.snippet ?? "", 300).text,
      highlights: clip(row.snippet ?? "", SEARCH_HIGHLIGHT_CHARS).text,
      ...(input.includeContent && { content: content[index] ?? "" }),
    })),
  };
}

const SCRAPE_UNSUPPORTED =
  "This deployment reads pages as Markdown only. Remove query, parser, jsonSchema, screenshot and includeHtml, or set CONTEXT_API_KEY and unset REPLYNODES_API_KEY.";

export async function scrapePage(input: ScrapePageInput) {
  if (
    input.query ||
    input.parser ||
    input.jsonSchema ||
    input.screenshot ||
    input.includeHtml
  ) {
    throw new AppError("VALIDATION_ERROR", SCRAPE_UNSUPPORTED);
  }
  const url = publicUrl(input.url);
  const page = await scrapeMarkdown(url, input.maxChars * 2);
  if (!page.markdown?.trim()) {
    throw new AppError("NOT_FOUND", "The page was not found on that site.");
  }
  const content = clip(page.markdown, input.maxChars);
  return {
    page: {
      url,
      finalUrl: page.url ?? url,
      seo: null,
      content: content.text,
      contentTruncated: content.truncated || page.truncated === true,
    },
    screenshotImage: null,
  };
}

export async function mapWebsite(input: MapWebsiteInput) {
  const domain = publicDomain(input.domain);
  const maxLinks = Math.min(input.maxLinks, MAP_MAX_ROWS);
  const data = parseReplynodes(
    "/v1/webcontext/map",
    mapSchema,
    await replynodesGet("/v1/webcontext/map", { url: `https://${domain}/` }),
  );
  const search = input.search?.toLowerCase();
  let pattern: RegExp | null = null;
  if (input.urlRegex) {
    try {
      pattern = new RegExp(input.urlRegex);
    } catch {
      throw new AppError(
        "VALIDATION_ERROR",
        "urlRegex is not a valid pattern.",
      );
    }
  }
  const urls = data.urls
    .filter((url) => {
      const host = hostOf(url);
      if (!host) return false;
      if (!input.includeSubdomains && host !== domain.replace(/^www\./, ""))
        return false;
      if (search && !url.toLowerCase().includes(search)) return false;
      return !pattern || pattern.test(url);
    })
    .slice(0, maxLinks);
  return {
    domain,
    urls: urls.map((url) => ({
      url,
      title: null,
      description: null,
      language: null,
    })),
  };
}

export async function crawlWebsite(input: CrawlWebsiteInput) {
  const url = publicUrl(input.url);
  const maxPages = Math.min(input.maxPages, CRAWL_MAX_PAGES);
  const data = parseReplynodes(
    "/v1/webcontext/crawl",
    crawlSchema,
    await replynodesGet(
      "/v1/webcontext/crawl",
      {
        url,
        max_pages: String(maxPages),
        max_depth:
          input.maxDepth === undefined
            ? undefined
            : String(Math.min(Math.max(input.maxDepth, 1), 3)),
      },
      110_000,
    ),
  );
  const include = input.urlRegex ? new RegExp(input.urlRegex) : null;
  const exclude = input.excludeUrlRegex
    ? new RegExp(input.excludeUrlRegex)
    : null;
  return {
    pages: data.pages
      .filter((p) => (!include || include.test(p.url)) && !exclude?.test(p.url))
      .slice(0, maxPages)
      .map((page) => {
        const content = clip(page.markdown ?? "", CRAWL_PAGE_CHARS);
        return {
          url: page.url,
          title: page.title || null,
          depth: page.depth ?? 0,
          statusCode: page.error ? 0 : 200,
          success: !page.error,
          description: page.metadata?.description ?? null,
          content: content.text,
          contentTruncated: content.truncated,
        };
      }),
  };
}

export async function getBrandProfile(input: {
  domain?: string;
  name?: string;
}) {
  if (!input.domain) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Pass a domain. Looking a brand up by name needs CONTEXT_API_KEY.",
    );
  }
  const domain = publicDomain(input.domain);
  const brand = parseReplynodes(
    "/v1/brand/retrieve",
    brandSchema,
    await replynodesGet("/v1/brand/retrieve", { domain }),
  );
  return {
    domain: brand.domain ?? domain,
    name: brand.name ?? null,
    description: brand.description ?? null,
    slogan: null,
    industries: [] as string[],
    employees: null,
    location: null,
    email: null,
    phone: null,
    socials: (brand.social_links ?? []).flatMap((url) => {
      const type = hostOf(url)?.split(".")[0];
      return type ? [{ type, url }] : [];
    }),
    links: {} as Record<string, string>,
    colors: (brand.colors ?? []).flatMap((c) => (c.hex ? [c.hex] : [])),
    logos: [
      ...(brand.primary_logo
        ? [{ url: brand.primary_logo, mode: null, type: "primary" }]
        : []),
      ...(brand.logos ?? []).map((logo) => ({
        url: logo.url,
        mode: null,
        type: logo.kind ?? null,
      })),
    ].slice(0, 3),
  };
}
