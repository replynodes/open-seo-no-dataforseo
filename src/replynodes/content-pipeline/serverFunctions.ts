import { createServerFn } from "@tanstack/react-start";
import { ContentPipelineService } from "@/replynodes/content-pipeline/ContentPipelineService";
import {
  pipelinePostSchema,
  pipelineProjectSchema,
} from "@/replynodes/content-pipeline/schema";
import { requireProjectRead } from "@/serverFunctions/middleware";

const domainOf = (project: { domain?: unknown }) =>
  typeof project.domain === "string" ? project.domain : null;

export const getPipelineBoard = createServerFn({ method: "GET" })
  .middleware(requireProjectRead)
  .validator(pipelineProjectSchema)
  .handler(async ({ context }) =>
    ContentPipelineService.loadBoard({
      projectId: context.projectId,
      projectDomain: domainOf(context.project),
    }),
  );

export const getPipelinePost = createServerFn({ method: "GET" })
  .middleware(requireProjectRead)
  .validator(pipelinePostSchema)
  .handler(async ({ data, context }) =>
    ContentPipelineService.getPost({
      projectId: context.projectId,
      projectDomain: domainOf(context.project),
      issueNumber: data.issueNumber,
    }),
  );

export const getPipelinePerformance = createServerFn({ method: "GET" })
  .middleware(requireProjectRead)
  .validator(pipelinePostSchema)
  .handler(async ({ data, context }) =>
    ContentPipelineService.getPerformance({
      projectId: context.projectId,
      projectDomain: domainOf(context.project),
      issueNumber: data.issueNumber,
    }),
  );
