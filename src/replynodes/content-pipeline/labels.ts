import type { Column, PostState } from "./schema";

export const COLUMN_TITLE: Record<"ideas" | Column, string> = {
  ideas: "Ideas",
  drafting: "Drafting",
  review: "AI Review",
  approval: "Your Approval",
  watching: "Watching",
};

export const STATE_LABEL: Record<PostState, string> = {
  queued: "Queued",
  drafting: "Drafting",
  changes: "Changes asked",
  stopped: "Stopped",
  reviewing: "Reviewing",
  recheck: "Checking again",
  ready: "Ready",
};

/** A history entry: a state or check label in words. */
export function historyLabel(label: string): string {
  if (label === "check:ok") return "Publish check passed";
  if (label === "check:problem") return "Published with a problem";
  const state = label.startsWith("post:") ? label.slice(5) : null;
  const known = Object.entries(STATE_LABEL).find(([key]) => key === state);
  return known ? known[1] : label;
}

const DATE = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

export function shortDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : DATE.format(date);
}
