import { chunk } from "remeda";
import { z } from "zod";
import planJson from "../../../content/calendar.json";
import { toSlug } from "./board";
import type { BoardGithub } from "./github";
import { postPath, readPostFile } from "./postText";

// The posts already on the site: content/calendar.json, plus the files of
// content/blog that the plan doesn't list.

export type Published = { slug: string; title: string; date: string | null };

const entrySchema = z.object({
  date: z.string(),
  slug: z.string(),
  title: z.string(),
  status: z.string().optional(),
});

export const calendarPosts: Published[] = z
  .array(entrySchema)
  .parse(planJson.posts)
  .filter((post) => post.status !== "planned");

type Reader = Pick<BoardGithub, "listFiles" | "readFile">;

async function blogSlugs(github: Reader): Promise<string[]> {
  const files = await github.listFiles("content/blog");
  return files.flatMap((name) => {
    const slug = name.endsWith(".mdx") ? toSlug(name.slice(0, -4)) : null;
    return slug ?? [];
  });
}

/** Reads only the files the plan lacks. A draft isn't published. */
export async function listPublished(github: Reader): Promise<Published[]> {
  const planned = new Set(calendarPosts.map((post) => post.slug));
  const extra = (await blogSlugs(github)).filter((slug) => !planned.has(slug));
  const found: Published[] = [...calendarPosts];
  // A Worker opens at most six connections at once.
  for (const batch of chunk(extra, 6)) {
    await Promise.all(
      batch.map(async (slug) => {
        const file = await github.readFile(postPath(slug));
        const post = file === null ? null : readPostFile(file, slug);
        if (!post || post.draft) return;
        found.push({ slug, title: post.title, date: post.date });
      }),
    );
  }
  return found;
}

/**
 * One published post with its text. The slug comes from the browser, so it
 * must be on the list before anything is read for it.
 */
export async function findPublished(github: Reader, slug: string) {
  const planned = calendarPosts.find((post) => post.slug === slug);
  if (!planned && !(await blogSlugs(github)).includes(slug)) return null;
  const file = await github.readFile(postPath(slug));
  const post =
    file === null
      ? null
      : readPostFile(file.slice(0, 200_000), planned?.title ?? slug);
  if (!planned && (!post || post.draft)) return null;
  return {
    slug,
    title: planned?.title ?? post?.title ?? slug,
    date: planned?.date ?? post?.date ?? null,
    post,
  };
}
