import { createServerFn } from "@tanstack/react-start";
import { ContentCalendarService } from "@/server/features/content-calendar/services/ContentCalendarService";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { contentCalendarProjectSchema } from "@/types/schemas/contentCalendar";

export const getContentCalendar = createServerFn({ method: "GET" })
  .middleware(requireProjectContext)
  .validator(contentCalendarProjectSchema)
  .handler(async ({ context }) => {
    const domain: unknown = context.project.domain;
    return ContentCalendarService.getCalendar({
      projectId: context.projectId,
      projectDomain: typeof domain === "string" ? domain : null,
    });
  });
