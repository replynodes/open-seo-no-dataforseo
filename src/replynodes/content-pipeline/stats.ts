import type { PageStats } from "./schema";

type Row = {
  keys?: string[];
  clicks: number;
  impressions: number;
  position?: number;
};

/** Adds rows up; position is weighted by views. */
export function sumRows(rows: Row[]): PageStats {
  let views = 0;
  let clicks = 0;
  let positions = 0;
  for (const row of rows) {
    views += row.impressions;
    clicks += row.clicks;
    positions += (row.position ?? 0) * row.impressions;
  }
  return { views, clicks, position: views > 0 ? positions / views : null };
}

/** A page's identity: host without "www." and path without a final slash. */
export function pageKey(url: string): string | null {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname.replace(/\/$/, "")}`;
  } catch {
    return null;
  }
}
