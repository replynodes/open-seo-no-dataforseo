import type { AgeNote, PostCard } from "./schema";

// The rules of the Watching column.

/** Younger than this since publishing or a rewrite is too early to judge. */
const JUDGE_AFTER_DAYS = 21;

const daysBetween = (from: string, to: string) =>
  (Date.parse(to) - Date.parse(from)) / (24 * 60 * 60 * 1000);

export function ageNote(input: {
  publishedOn: string | null;
  rewrittenOn: string | null;
  views: number;
  today: string;
}): AgeNote | null {
  const young = (date: string | null) =>
    date !== null && daysBetween(date, input.today) < JUDGE_AFTER_DAYS;
  if (young(input.publishedOn) && input.views === 0) return "first_numbers";
  return young(input.publishedOn) || young(input.rewrittenOn)
    ? "too_early"
    : null;
}

/**
 * One card per slug: a post with an issue keeps its issue card, wherever on
 * the board that is.
 */
export function withoutFiled<Post extends { slug: string }>(
  published: Post[],
  cards: { slug: string | null }[],
): Post[] {
  const filed = new Set(cards.map((card) => card.slug));
  return published.filter((post) => !filed.has(post.slug));
}

/** Problems first, then most views, then the newest. */
export function watchingOrder(a: PostCard, b: PostCard): number {
  return (
    Number(b.check === "problem") - Number(a.check === "problem") ||
    (b.stats?.views ?? -1) - (a.stats?.views ?? -1) ||
    (b.publishedOn ?? "").localeCompare(a.publishedOn ?? "") ||
    a.title.localeCompare(b.title)
  );
}
