import {
  GscNotConnectedError,
  isExpectedGrantFailure,
} from "@/server/features/gsc/services/GscService";

/** Not connected, or a dead/denied grant (token failure or 401/403): the page
 *  renders the connect card. Other statuses (429, 5xx) are real faults. */
export async function withGscConnection<T extends Record<string, unknown>>(
  load: () => Promise<T>,
): Promise<({ connected: true } & T) | { connected: false }> {
  try {
    return { connected: true as const, ...(await load()) };
  } catch (error) {
    if (
      error instanceof GscNotConnectedError ||
      isExpectedGrantFailure(error)
    ) {
      return { connected: false as const };
    }
    throw error;
  }
}
