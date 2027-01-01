import { z } from "zod";
import { parse as parseYaml } from "yaml";

// Reads a post's Markdown or MDX as text. MDX is never compiled or run: its
// imports and exports are dropped, and the renderer skips its tags.

const FRONT_MATTER_RE = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

const frontMatterSchema = z.object({
  title: z.string().optional().catch(undefined),
  description: z.string().optional().catch(undefined),
});

function readFrontMatter(yaml: string) {
  try {
    return frontMatterSchema.parse(parseYaml(yaml) ?? {});
  } catch {
    return {};
  }
}

/** Drops `import` and `export` lines outside code fences. */
function withoutModuleLines(markdown: string): string {
  let inFence = false;
  return markdown
    .split("\n")
    .filter((line) => {
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
      return inFence || !/^(import|export)\s/.test(line);
    })
    .join("\n");
}

function countWords(markdown: string): number {
  const text = markdown
    .replace(/<[^>]*>/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1");
  return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

export function readPostFile(file: string, fallbackTitle: string) {
  const match = FRONT_MATTER_RE.exec(file);
  const meta = match ? readFrontMatter(match[1]) : {};
  const markdown = withoutModuleLines(
    match ? file.slice(match[0].length) : file,
  ).trim();
  return {
    title: meta.title ?? fallbackTitle,
    description: meta.description ?? null,
    markdown,
    wordCount: countWords(markdown),
  };
}

/** The post among a pull request's changed files. */
export function findPostFile(
  files: { filename: string; status: string }[],
): string | null {
  const posts = files
    .filter(
      (file) =>
        file.status !== "removed" &&
        /\.mdx?$/i.test(file.filename) &&
        !file.filename.startsWith("content/strategy/") &&
        !file.filename.split("/").includes(".."),
    )
    .map((file) => file.filename);
  return posts.find((name) => /blog|posts?\//i.test(name)) ?? posts[0] ?? null;
}
