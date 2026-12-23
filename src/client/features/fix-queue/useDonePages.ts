import { useState } from "react";
import { z } from "zod";

const storageKey = (projectId: string) => `fix-queue-done:${projectId}`;

// Page URL → the day it was marked done (YYYY-MM-DD).
const donePagesSchema = z.record(z.string(), z.string());

function loadDonePages(projectId: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(storageKey(projectId));
    if (!raw) return {};
    return donePagesSchema.parse(JSON.parse(raw));
  } catch {
    return {};
  }
}

/** Pages marked done in the fix queue. A per-project browser list: marking a
 *  page done only hides it from the open queue while the fix takes effect. */
export function useDonePages(projectId: string) {
  const [state, setState] = useState(() => ({
    projectId,
    done: loadDonePages(projectId),
  }));
  const done =
    state.projectId === projectId ? state.done : loadDonePages(projectId);

  function save(next: Record<string, string>) {
    setState({ projectId, done: next });
    try {
      localStorage.setItem(storageKey(projectId), JSON.stringify(next));
    } catch {
      // Keep the choice for this visit when browser storage is unavailable.
    }
  }

  return {
    done,
    markDone: (page: string) =>
      save({ ...done, [page]: new Date().toISOString().slice(0, 10) }),
    reopen: (page: string) =>
      save(
        Object.fromEntries(
          Object.entries(done).filter(([donePage]) => donePage !== page),
        ),
      ),
  };
}
