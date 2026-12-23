import { createFileRoute } from "@tanstack/react-router";
import { ContentCalendarPage } from "@/client/features/content-calendar/ContentCalendarPage";
import { pageHead } from "@/client/lib/pageHead";
import { contentCalendarSearchSchema } from "@/types/schemas/contentCalendar";

export const Route = createFileRoute("/_app/p/$projectId/calendar")({
  head: () => pageHead("Content Calendar"),
  validateSearch: contentCalendarSearchSchema,
  component: ContentCalendarRoute,
});

function ContentCalendarRoute() {
  const { projectId } = Route.useParams();
  const { month } = Route.useSearch();
  return <ContentCalendarPage projectId={projectId} month={month} />;
}
