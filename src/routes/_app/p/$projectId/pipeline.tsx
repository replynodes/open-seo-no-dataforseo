import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "@/client/lib/pageHead";
import { ContentPipelinePage } from "@/replynodes/content-pipeline/ContentPipelinePage";
import { pipelineSearchSchema } from "@/replynodes/content-pipeline/schema";

export const Route = createFileRoute("/_app/p/$projectId/pipeline")({
  head: () => pageHead("Content Pipeline"),
  validateSearch: pipelineSearchSchema,
  component: ContentPipelineRoute,
});

function ContentPipelineRoute() {
  const { projectId } = Route.useParams();
  const { post } = Route.useSearch();
  return <ContentPipelinePage projectId={projectId} openPost={post} />;
}
