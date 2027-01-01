import { isRecord } from "@/server/lib/dataforseo/envelope";

const tregResponses = new WeakSet<Response>();

export function rememberTregResponse(response: Response) {
  tregResponses.add(response);
  return response;
}

/**
 * treg can leave DataForSEO's `cost` out of the body and report its own charge
 * in a header, in millionths of a dollar, for the whole call. Billing needs a
 * cost on every task, so each gets an equal share (zero without the header).
 * Every task of a charged batch then counts as charged, so a rejected one is
 * never sent, and paid for, a second time.
 */
export function fillTregCost(response: Response, body: unknown) {
  if (!tregResponses.has(response) || !isRecord(body)) return;
  if (!Array.isArray(body.tasks)) return;
  const tasks = body.tasks.filter(isRecord);
  if (tasks.some((task) => typeof task.cost === "number")) return;
  const micro = Number(response.headers.get("X-Treg-Cost-Micro"));
  const usd = Number.isFinite(micro) && micro > 0 ? micro / 1_000_000 : 0;
  for (const task of tasks) task.cost = usd / tasks.length;
}
