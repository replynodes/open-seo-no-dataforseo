import { createServerFn } from "@tanstack/react-start";
import { ContentCalendarService } from "@/server/features/content-calendar/services/ContentCalendarService";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { contentCalendarProjectSchema } from "@/types/schemas/contentCalendar";

export const getContentCalendar = createServerFn({ method: "GET" })
  .middleware(requireProjectContext)
  .validator(contentCalendarProjectSchema)
  .handler(async ({ context }) =>
    ContentCalendarService.getCalendar({ projectId: context.projectId }),
  );
