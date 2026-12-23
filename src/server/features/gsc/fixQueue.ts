import { sort } from "remeda";
import type { GscSearchAnalyticsRow } from "@/server/lib/gscClient";

/**
 * The fix queue: the property's pages that are worth working on next, built
 * from Search Console rows the app already reads (pages for this period and
 * the one before, plus query+page rows for each page's top queries). Pure, so
 * the rules are unit testable without a GSC client.
 */

export type FixReason = "low_ctr" | "striking_distance" | "declining";

type TopQuery = {
  query: string;
  clicks: number;
  impressions: number;
  position: number;
};

type FixQueueItem = {
  page: string;
  clicks: number;
  impressions: number;
  ctr: number;
  /** Null for a page that dropped out of this period's results. */
  position: number | null;
  /** Null when the previous period's rows can't say (a page past their cap). */
  prevClicks: number | null;
  prevImpressions: number | null;
  /** Every rule the page meets, the one worth most clicks first. */
  reasons: FixReason[];
  /** Rough extra clicks over the period if the first reason is fixed. */
  potentialClicks: number;
  topQueries: TopQuery[];
};

// A page needs this many impressions before its CTR or position means much.
const MIN_IMPRESSIONS = 20;
const LOW_CTR_MIN_IMPRESSIONS = 50;
const DECLINE_MIN_PREV_IMPRESSIONS = 50;
const DECLINE_MIN_PREV_CLICKS = 5;
// Kept at or below this share of the previous period counts as declining.
const DECLINE_RATIO = 0.6;
const STRIKING_MIN_POSITION = 5;
const STRIKING_MAX_POSITION = 20;
// Striking-distance pages are scored as if they reached position 5.
const STRIKING_TARGET_POSITION = 5;
const TOP_QUERY_LIMIT = 3;
const QUEUE_LIMIT = 100;

/** A rough organic CTR by position (1 to 10), from public click-curve
 *  studies. It only ranks pages against each other, so precision is not the
 *  point: what matters is that position 3 earns far more than position 9. */
const EXPECTED_CTR_TOP_10 = [
  0.28, 0.15, 0.1, 0.07, 0.05, 0.04, 0.03, 0.025, 0.02, 0.018,
];

function expectedCtr(position: number): number {
  const rank = Math.max(1, Math.round(position));
  if (rank <= 10) return EXPECTED_CTR_TOP_10[rank - 1];
  return rank <= 20 ? 0.01 : 0.005;
}

function byPage(rows: GscSearchAnalyticsRow[]) {
  const pages = new Map<string, GscSearchAnalyticsRow>();
  for (const row of rows) {
    const page = row.keys?.[0];
    if (page) pages.set(page, row);
  }
  return pages;
}

function topQueriesByPage(queryPageRows: GscSearchAnalyticsRow[]) {
  const grouped = new Map<string, TopQuery[]>();
  for (const row of queryPageRows) {
    const query = row.keys?.[0];
    const page = row.keys?.[1];
    if (!query || !page || typeof row.position !== "number") continue;
    const list = grouped.get(page) ?? [];
    list.push({
      query,
      clicks: row.clicks,
      impressions: row.impressions,
      position: row.position,
    });
    grouped.set(page, list);
  }
  const top = new Map<string, TopQuery[]>();
  for (const [page, list] of grouped) {
    top.set(
      page,
      sort(list, (a, b) => b.impressions - a.impressions).slice(
        0,
        TOP_QUERY_LIMIT,
      ),
    );
  }
  return top;
}

/** Extra clicks each rule the page meets could bring, largest first. */
function scoreReasons(input: {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number | null;
  prevClicks: number | null;
  prevImpressions: number | null;
  prevPosition: number | null;
}): { reason: FixReason; gain: number }[] {
  const { clicks, impressions, ctr, position } = input;
  const scored: { reason: FixReason; gain: number }[] = [];

  if (position !== null && impressions >= MIN_IMPRESSIONS) {
    const expected = expectedCtr(position);
    // Shown often but clicked far less than its position usually earns:
    // the title and description are the fix.
    if (
      impressions >= LOW_CTR_MIN_IMPRESSIONS &&
      position <= STRIKING_MAX_POSITION &&
      ctr < expected / 2
    ) {
      scored.push({ reason: "low_ctr", gain: impressions * (expected - ctr) });
    }
    // Close to page one, and not already clicked like a top-5 result.
    const target = expectedCtr(STRIKING_TARGET_POSITION);
    if (
      position >= STRIKING_MIN_POSITION &&
      position <= STRIKING_MAX_POSITION &&
      ctr < target
    ) {
      scored.push({
        reason: "striking_distance",
        gain: impressions * (target - ctr),
      });
    }
  }

  const { prevClicks, prevImpressions, prevPosition } = input;
  const lostImpressions =
    prevImpressions !== null &&
    prevImpressions >= DECLINE_MIN_PREV_IMPRESSIONS &&
    impressions <= prevImpressions * DECLINE_RATIO;
  const lostClicks =
    prevClicks !== null &&
    prevClicks >= DECLINE_MIN_PREV_CLICKS &&
    clicks <= prevClicks * DECLINE_RATIO;
  if (lostImpressions || lostClicks) {
    const fromImpressions =
      prevImpressions !== null && prevPosition !== null
        ? (prevImpressions - impressions) * expectedCtr(prevPosition)
        : 0;
    const fromClicks = prevClicks !== null ? prevClicks - clicks : 0;
    scored.push({
      reason: "declining",
      gain: Math.max(fromImpressions, fromClicks, 0),
    });
  }

  return sort(scored, (a, b) => b.gain - a.gain);
}

/**
 * Pages to fix, most potential clicks first, capped at 100.
 *
 * `pageRows` and `prevPageRows` are `["page"]` rows for this period and the
 * one before, each read with `pageRowLimit`. GSC returns the most-clicked
 * rows first, so a page missing from a partial page of rows had none; from a
 * full page, its numbers are unknown and the decline rule skips it.
 */
export function buildFixQueue(input: {
  pageRows: GscSearchAnalyticsRow[];
  prevPageRows: GscSearchAnalyticsRow[];
  queryPageRows: GscSearchAnalyticsRow[];
  pageRowLimit: number;
}): { items: FixQueueItem[]; hasMore: boolean } {
  const current = byPage(input.pageRows);
  const previous = byPage(input.prevPageRows);
  const currentComplete = input.pageRows.length < input.pageRowLimit;
  const previousComplete = input.prevPageRows.length < input.pageRowLimit;
  const topQueries = topQueriesByPage(input.queryPageRows);

  const items: FixQueueItem[] = [];
  const addItem = (
    page: string,
    row: GscSearchAnalyticsRow | undefined,
    before: GscSearchAnalyticsRow | undefined,
  ) => {
    const clicks = row?.clicks ?? 0;
    const impressions = row?.impressions ?? 0;
    const ctr = impressions > 0 ? clicks / impressions : 0;
    const position =
      row && typeof row.position === "number" ? row.position : null;
    const prevClicks = before?.clicks ?? (previousComplete ? 0 : null);
    const prevImpressions =
      before?.impressions ?? (previousComplete ? 0 : null);
    const scored = scoreReasons({
      clicks,
      impressions,
      ctr,
      position,
      prevClicks,
      prevImpressions,
      prevPosition:
        before && typeof before.position === "number" ? before.position : null,
    });
    if (scored.length === 0) return;
    items.push({
      page,
      clicks,
      impressions,
      ctr,
      position,
      prevClicks,
      prevImpressions,
      reasons: scored.map((entry) => entry.reason),
      potentialClicks: scored[0].gain,
      topQueries: topQueries.get(page) ?? [],
    });
  };

  for (const [page, row] of current) addItem(page, row, previous.get(page));
  // A page that had impressions before and none now lost the most of all,
  // but only a partial current page of rows proves it is really gone.
  if (currentComplete) {
    for (const [page, before] of previous) {
      if (!current.has(page)) addItem(page, undefined, before);
    }
  }

  const ranked = sort(
    items,
    (a, b) =>
      b.potentialClicks - a.potentialClicks || b.impressions - a.impressions,
  );
  return {
    items: ranked.slice(0, QUEUE_LIMIT),
    hasMore: ranked.length > QUEUE_LIMIT,
  };
}
