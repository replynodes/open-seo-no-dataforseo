import planJson from "../../../content/calendar.json";
import { KeywordResearchService } from "@/server/features/keywords/services/KeywordResearchService";
import {
  getOptionalEnvValue,
  isEveryAppServerAuthMode,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";
import { normalizeDomain } from "@/types/schemas/domain";
import type { PostIssue } from "./board";
import { createBoardGithub } from "./github";

// Who may see the board, and what its pages are.

export type Project = { projectId: string; projectDomain: string | null };

// The site these posts belong to, shared with the Content Calendar.
const {
  domain: SITE_DOMAIN,
  postUrl: POST_URL,
  timeZone: TIME_ZONE,
} = planJson;

/** A scheduled post has no page yet. */
export function liveUrlFor(
  issue: PostIssue,
  scheduledFor: string | null,
): string | null {
  if (issue.column !== "watching" || !issue.slug || scheduledFor) return null;
  return POST_URL.replaceAll("{slug}", issue.slug);
}

/** The post's publish date, if it is after today on the site. */
export function futureDate(date: string | null): string | null {
  // "en-CA" formats a date as YYYY-MM-DD.
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return date && date > today ? date : null;
}

function sameSite(projectDomain: string | null): boolean {
  if (!projectDomain) return false;
  try {
    return normalizeDomain(projectDomain) === normalizeDomain(SITE_DOMAIN);
  } catch {
    return false;
  }
}

/**
 * The board's GitHub access, or why there is none. The token reads one
 * repository for the whole install, so only a self-hosted install shows it,
 * and only in the site's own project.
 */
export async function connect(project: Project) {
  if ((await isHostedServerAuthMode()) || (await isEveryAppServerAuthMode())) {
    return { ok: false as const, why: { status: "unavailable" as const } };
  }
  const repo = (await getOptionalEnvValue("BOARD_GITHUB_REPO"))?.trim();
  const token = (await getOptionalEnvValue("BOARD_GITHUB_TOKEN"))?.trim();
  const validRepo = repo && /^[\w-][\w.-]*\/[\w-][\w.-]*$/.test(repo);
  if (!validRepo || !token) {
    const missing = [
      ...(validRepo ? [] : ["BOARD_GITHUB_REPO"]),
      ...(token ? [] : ["BOARD_GITHUB_TOKEN"]),
    ];
    return {
      ok: false as const,
      why: { status: "not_set_up" as const, missing },
    };
  }
  if (!sameSite(project.projectDomain)) {
    return {
      ok: false as const,
      why: { status: "other_site" as const, domain: SITE_DOMAIN },
    };
  }
  return {
    ok: true as const,
    repo,
    github: createBoardGithub({ repo, token }),
  };
}

export async function savedKeywords(projectId: string) {
  const { rows } = await KeywordResearchService.exportSavedKeywords({
    projectId,
    sort: "searchVolume",
    order: "desc",
  });
  return rows;
}
