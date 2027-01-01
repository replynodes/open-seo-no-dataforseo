// Edits the date lines of a post's front matter, and nothing else. The MDX is
// only ever handled as text.

const FRONT_MATTER_RE =
  /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$))/;
const DATE_LINE = /^date:[^\r\n]*/m;
const MODIFIED_LINE = /^lastModified:[^\r\n]*/m;

/** Null when the file has no front matter with a date line. */
export function setDate(
  file: string,
  field: "date" | "lastModified",
  value: string,
): string | null {
  const match = FRONT_MATTER_RE.exec(file);
  if (!match || !DATE_LINE.test(match[2])) return null;
  const [all, open, body, close] = match;
  const line = `${field}: "${value}"`;
  const eol = open.endsWith("\r\n") ? "\r\n" : "\n";
  const next =
    field === "date"
      ? body.replace(DATE_LINE, line)
      : MODIFIED_LINE.test(body)
        ? body.replace(MODIFIED_LINE, line)
        : body.replace(DATE_LINE, (date) => `${date}${eol}${line}`);
  return open + next + close + file.slice(all.length);
}

/** The file without its two date lines, to tell whether only they differ. */
export function withoutDates(file: string): string {
  const match = FRONT_MATTER_RE.exec(file);
  if (!match) return file;
  const [all, open, body, close] = match;
  const kept = body
    .split(/\r?\n/)
    .filter((line) => !DATE_LINE.test(line) && !MODIFIED_LINE.test(line));
  return open + kept.join("\n") + close + file.slice(all.length);
}
