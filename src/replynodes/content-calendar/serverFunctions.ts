import { createServerFn } from "@tanstack/react-start";
import { ContentCalendarService } from "@/replynodes/content-calendar/ContentCalendarService";
import { requireProjectRead } from "@/serverFunctions/middleware";
import { contentCalendarProjectSchema } from "@/replynodes/content-calendar/schema";

export const getContentCalendar = createServerFn({ method: "GET" })
  .middleware(requireProjectRead)
  .validator(contentCalendarProjectSchema)
  .handler(async ({ context }) => {
    const domain: unknown = context.project.domain;
    return ContentCalendarService.getCalendar({
      projectId: context.projectId,
      projectDomain: typeof domain === "string" ? domain : null,
    });
  });
