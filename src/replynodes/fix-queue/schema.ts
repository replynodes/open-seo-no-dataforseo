import { z } from "zod";
import { SEARCH_PERFORMANCE_RANGES } from "@/types/schemas/search-performance";

/** The fix queue reads overall Web search only, the one view with queries
 *  and positions, so it takes just the date range. */
export const fixQueueInputSchema = z.object({
  projectId: z.string().min(1),
  dateRange: z.enum(SEARCH_PERFORMANCE_RANGES).default("last_28_days"),
});

/** /p/$projectId/fix-queue query params. */
export const fixQueueSearchSchema = z.object({
  range: z.enum(SEARCH_PERFORMANCE_RANGES).optional().catch(undefined),
});
