import { createServerFn } from "@tanstack/react-start";
import { buildFixQueue } from "@/server/features/gsc/fixQueue";
import {
  GSC_API_MAX_ROW_LIMIT,
  resolveDateRange,
} from "@/server/features/gsc/searchAnalytics";
import { previousPeriod } from "@/server/features/gsc/searchPerformanceReport";
import { GscService } from "@/server/features/gsc/services/GscService";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { withGscConnection } from "@/server/features/gsc/services/searchPerformance";
import { fixQueueInputSchema } from "@/types/schemas/search-performance";

// Pages per period; a page past it is compared as unknown.
const FIX_QUEUE_PAGE_ROW_LIMIT = 1000;

/**
 * The fix queue: pages worth working on next (low CTR for their position,
 * striking distance, or losing impressions or clicks against the previous
 * period), each with its top queries. Overall Web search only. Three Search
 * Console calls, all first-party GSC data, free.
 */
export const getFixQueue = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(fixQueueInputSchema)
  .handler(async ({ data, context }) => {
    const { startDate, endDate } = resolveDateRange({
      dateRange: data.dateRange,
    });
    const prev = previousPeriod(startDate, endDate);
    const web = {
      projectId: context.projectId,
      type: "web" as const,
      scope: "overall" as const,
    };

    return withGscConnection(async () => {
      const [pages, prevPages, queryPages] = await Promise.all([
        GscService.getPerformance({
          ...web,
          startDate,
          endDate,
          dimensions: ["page"],
          rowLimit: FIX_QUEUE_PAGE_ROW_LIMIT,
        }),
        GscService.getPerformance({
          ...web,
          startDate: prev.startDate,
          endDate: prev.endDate,
          dimensions: ["page"],
          rowLimit: FIX_QUEUE_PAGE_ROW_LIMIT,
        }),
        GscService.getPerformance({
          ...web,
          startDate,
          endDate,
          dimensions: ["query", "page"],
          // Rows come sorted by clicks, and the pages to fix have few, so
          // read Google's largest page to reach their queries.
          rowLimit: GSC_API_MAX_ROW_LIMIT,
        }),
      ]);

      return {
        range: { startDate, endDate },
        ...buildFixQueue({
          pageRows: pages.rows,
          prevPageRows: prevPages.rows,
          queryPageRows: queryPages.rows,
          pageRowLimit: FIX_QUEUE_PAGE_ROW_LIMIT,
        }),
      };
    });
  });
