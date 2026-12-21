import { afterEach, describe, expect, it, vi } from "vitest";
import {
  crawlWebsite,
  getBrandProfile,
  mapWebsite,
  scrapePage,
  searchWeb,
} from "@/server/lib/replynodes/web-research";

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async (name: string) =>
    ({ REPLYNODES_API_KEY: "rn-key" })[name],
  isEveryAppServerAuthMode: async () => false,
  isHostedServerAuthMode: async () => false,
}));

const calls: { url: URL; auth: string | null }[] = [];

function reply(data: unknown, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: URL, init: { headers: Record<string, string> }) => {
      calls.push({ url: input, auth: init.headers.authorization ?? null });
      return new Response(
        JSON.stringify({ data, meta: { request_id: "r1" } }),
        {
          status,
        },
      );
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  calls.length = 0;
});

describe("ReplyNodes web research", () => {
  it("searches with q and limit and maps the rows", async () => {
    reply({
      data: [
        { rank: 1, title: "A", snippet: "about a", url: "https://a.com/x" },
      ],
    });
    const { results } = await searchWeb({
      query: "seo tools",
      numResults: 3,
      excludeDomains: ["spam.com"],
      freshness: "last_week",
      includeContent: false,
    });
    const call = calls[0];
    expect(call?.auth).toBe("Bearer rn-key");
    expect(call?.url.pathname).toBe("/v1/web/search");
    expect(call?.url.searchParams.get("q")).toBe("seo tools -site:spam.com");
    expect(call?.url.searchParams.get("limit")).toBe("3");
    expect(call?.url.searchParams.get("time_range")).toBe("week");
    expect(results[0]).toMatchObject({ rank: 1, domain: "a.com", title: "A" });
  });

  it("scrapes one page to Markdown and refuses unsupported options", async () => {
    reply({ url: "https://a.com/", markdown: "# Hello", truncated: false });
    const { page } = await scrapePage({
      url: "https://a.com/",
      maxChars: 8000,
    } as Parameters<typeof scrapePage>[0]);
    expect(page.content).toBe("# Hello");
    await expect(
      scrapePage({
        url: "https://a.com/",
        maxChars: 8000,
        screenshot: "viewport",
      } as Parameters<typeof scrapePage>[0]),
    ).rejects.toThrow(/Markdown only/);
  });

  it("maps a site and filters by search text", async () => {
    reply({
      url: "https://a.com/",
      count: 2,
      urls: ["https://a.com/blog/x", "https://a.com/pricing"],
    });
    const map = await mapWebsite({
      domain: "a.com",
      search: "blog",
      includeSubdomains: false,
      maxLinks: 10,
    });
    expect(map.urls.map((row) => row.url)).toEqual(["https://a.com/blog/x"]);
  });

  it("crawls with max_pages and flags failed pages", async () => {
    reply({
      pages: [
        { url: "https://a.com/", depth: 0, title: "Home", markdown: "hi" },
        { url: "https://a.com/x", depth: 1, error: "blocked" },
      ],
    });
    const { pages } = await crawlWebsite({
      url: "https://a.com/",
      maxPages: 5,
    });
    expect(calls[0]?.url.searchParams.get("max_pages")).toBe("5");
    expect(pages.map((page) => page.success)).toEqual([true, false]);
  });

  it("reads a brand by domain", async () => {
    reply({
      domain: "a.com",
      name: "A",
      colors: [{ hex: "#fff" }],
      social_links: ["https://x.com/a"],
      primary_logo: "https://a.com/logo.png",
    });
    const brand = await getBrandProfile({ domain: "a.com" });
    expect(brand).toMatchObject({ name: "A", colors: ["#fff"] });
    expect(brand.socials[0]?.url).toBe("https://x.com/a");
  });

  it("turns a 429 into a retry message", async () => {
    reply({}, 429);
    await expect(
      crawlWebsite({ url: "https://a.com/", maxPages: 1 }),
    ).rejects.toThrow(/busy/);
  });
});
