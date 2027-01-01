import planJson from "../../../content/calendar.json";
import { KeywordResearchService } from "@/server/features/keywords/services/KeywordResearchService";
import {
  getOptionalEnvValue,
  isEveryAppServerAuthMode,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";
import { normalizeDomain } from "@/types/schemas/domain";
import {
  BoardGithubError,
  createBoardGithub,
  type BoardGithub,
} from "./github";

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
  slug: string | null,
  scheduledFor: string | null,
): string | null {
  if (!slug || scheduledFor) return null;
  return POST_URL.replaceAll("{slug}", slug);
}

/** Today on the site, YYYY-MM-DD ("en-CA" formats it so). */
export function siteToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** The publish date, if it is after today on the site. */
export function futureDate(date: string | null): string | null {
  return date && date > siteToday() ? date : null;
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

/** Why the token can't write, or null when it can. */
export async function noWriteReason(
  github: BoardGithub,
): Promise<string | null> {
  try {
    const repo = await github.getRepo();
    const allowed = repo?.permissions?.push
      ? await Promise.all([
          github.mayPost("/git/refs"),
          github.mayPost("/issues"),
          github.mayPost("/pulls"),
        ])
      : [false];
    return allowed.every(Boolean)
      ? null
      : "BOARD_GITHUB_TOKEN can’t write. It needs read and write access to Contents, Issues and Pull requests.";
  } catch (error) {
    if (!(error instanceof BoardGithubError)) throw error;
    return `Write access couldn’t be checked. ${error.message}`;
  }
}
