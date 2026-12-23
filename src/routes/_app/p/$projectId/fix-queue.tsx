import {
  createFileRoute,
  stripSearchParams,
  useNavigate,
} from "@tanstack/react-router";
import { FixQueuePage } from "@/client/features/fix-queue/FixQueuePage";
import { pageHead } from "@/client/lib/pageHead";
import { fixQueueSearchSchema } from "@/types/schemas/search-performance";

export const Route = createFileRoute("/_app/p/$projectId/fix-queue")({
  head: () => pageHead("Fix Queue"),
  remountDeps: ({ params }) => params.projectId,
  validateSearch: fixQueueSearchSchema,
  search: {
    middlewares: [stripSearchParams({ range: "last_28_days" })],
  },
  component: FixQueueRoute,
});

function FixQueueRoute() {
  const { projectId } = Route.useParams();
  const navigate = useNavigate({ from: Route.fullPath });
  const { range } = Route.useSearch();
  return (
    <FixQueuePage
      projectId={projectId}
      range={range ?? "last_28_days"}
      onRangeChange={(next) => {
        void navigate({ search: { range: next }, replace: true });
      }}
    />
  );
}
