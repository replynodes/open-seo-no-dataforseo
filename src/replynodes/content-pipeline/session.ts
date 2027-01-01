import { connect, noWriteReason, type Project } from "./access";
import {
  BoardGithubError,
  BoardUnknownError,
  type BoardGithub,
} from "./github";

// Every button goes through here.

type Refusal = { ok: false; message: string };

export const refuse = (message: string): Refusal => ({ ok: false, message });

/** Presses already running, so a second one can't do the same thing twice. */
const busy = new Set<string>();

/**
 * Runs one button's work with a token that can write. `lock` is held while it
 * runs. A GitHub error here means nothing was written yet, unless the write got no
 * answer: each action reports its own half-done states.
 */
export async function withGithub<T>(
  project: Project,
  lock: string | null,
  work: (github: BoardGithub, repo: string) => Promise<T>,
): Promise<T | Refusal> {
  const connection = await connect(project);
  if (!connection.ok) {
    return refuse("The board isn’t available for this project.");
  }
  const key = lock && `${connection.repo}:${lock}`;
  if (key && busy.has(key)) {
    return refuse("This is already being done. Wait for it to finish.");
  }
  if (key) busy.add(key);
  try {
    const reason = await noWriteReason(connection.github);
    if (reason) return refuse(reason);
    return await work(connection.github, connection.repo);
  } catch (error) {
    if (!(error instanceof BoardGithubError)) throw error;
    return refuse(
      error instanceof BoardUnknownError
        ? error.message
        : `Nothing was changed. ${error.message}`,
    );
  } finally {
    if (key) busy.delete(key);
  }
}
