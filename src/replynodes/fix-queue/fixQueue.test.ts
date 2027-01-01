import { describe, expect, it } from "vitest";
import { buildFixQueue } from "@/replynodes/fix-queue/fixQueue";

const row = (
  keys: string[],
  clicks: number,
  impressions: number,
  position: number,
) => ({ keys, clicks, impressions, ctr: clicks / impressions, position });

describe("buildFixQueue", () => {
  it("flags low CTR, striking distance and declining pages, biggest gain first, with top queries", () => {
    const { items } = buildFixQueue({
      pageRows: [
        // Position 3 with no clicks: a title problem.
        row(["https://a.com/title"], 0, 400, 3),
        // Position 12: close to page one.
        row(["https://a.com/near"], 1, 300, 12),
        // Healthy: top position, good CTR.
        row(["https://a.com/fine"], 60, 200, 1.5),
        // Kept 40 of 200 impressions.
        row(["https://a.com/drop"], 0, 40, 30),
      ],
      prevPageRows: [
        row(["https://a.com/drop"], 2, 200, 8),
        // Gone from this period entirely.
        row(["https://a.com/gone"], 3, 120, 9),
      ],
      queryPageRows: [
        row(["near query", "https://a.com/near"], 1, 250, 11),
        row(["other", "https://a.com/near"], 0, 50, 15),
      ],
      pageRowLimit: 1000,
    });

    expect(items.map((item) => [item.page, item.reasons])).toEqual([
      ["https://a.com/title", ["low_ctr"]],
      ["https://a.com/near", ["striking_distance", "low_ctr"]],
      ["https://a.com/drop", ["declining"]],
      ["https://a.com/gone", ["declining"]],
    ]);
    expect(items[1].topQueries.map((query) => query.query)).toEqual([
      "near query",
      "other",
    ]);
    expect(items[3]).toMatchObject({ impressions: 0, position: null });
  });

  it("leaves out a striking-distance page already clicked like a top-5 result", () => {
    const { items } = buildFixQueue({
      pageRows: [row(["https://a.com/ok"], 6, 100, 8)],
      prevPageRows: [row(["https://a.com/ok"], 6, 100, 8)],
      queryPageRows: [],
      pageRowLimit: 1000,
    });
    expect(items).toEqual([]);
  });

  it("doesn't call a page declining when the previous period's rows are capped", () => {
    const { items } = buildFixQueue({
      pageRows: [row(["https://a.com/new"], 0, 10, 40)],
      prevPageRows: [row(["https://a.com/old"], 9, 500, 4)],
      queryPageRows: [],
      pageRowLimit: 1,
    });
    expect(items).toEqual([]);
  });
});
