import { normalizeKeyword } from "@/shared/keyword-text";

/** Words of a keyword, slug or title, with a plural "s" dropped. */
export function keywordWords(text: string): string[] {
  return normalizeKeyword(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) =>
      word.length > 3 && word.endsWith("s") && !word.endsWith("ss")
        ? word.slice(0, -1)
        : word,
    );
}
