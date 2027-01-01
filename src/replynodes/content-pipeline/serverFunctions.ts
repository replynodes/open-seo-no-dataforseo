import { createServerFn } from "@tanstack/react-start";
import { ContentPipelineService } from "@/replynodes/content-pipeline/ContentPipelineService";
import {
  actionForm,
  askForChanges,
  checkAgain,
  planRewrite,
  writePost,
} from "@/replynodes/content-pipeline/actions";
import { approval, approve } from "@/replynodes/content-pipeline/approve";
import {
  actionFormSchema,
  approveSchema,
  askChangesSchema,
  issueActionSchema,
  pipelinePostSchema,
  pipelineProjectSchema,
  planRewriteSchema,
  writePostSchema,
} from "@/replynodes/content-pipeline/schema";
import {
  requireProjectContext,
  requireProjectRead,
} from "@/serverFunctions/middleware";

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
      ref: data.ref,
    }),
  );

export const getPipelinePerformance = createServerFn({ method: "GET" })
  .middleware(requireProjectRead)
  .validator(pipelinePostSchema)
  .handler(async ({ data, context }) =>
    ContentPipelineService.getPerformance({
      projectId: context.projectId,
      projectDomain: domainOf(context.project),
      ref: data.ref,
    }),
  );

// The buttons. requireProjectContext: only a member who may work on the
// project, never a read-only one.

const projectOf = (context: {
  projectId: string;
  project: { domain?: unknown };
}) => ({
  projectId: context.projectId,
  projectDomain: domainOf(context.project),
});

export const getActionForm = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(actionFormSchema)
  .handler(async ({ data, context }) =>
    actionForm(projectOf(context), data.target),
  );

export const writePipelinePost = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(writePostSchema)
  .handler(async ({ data, context }) => writePost(projectOf(context), data));

export const planPipelineRewrite = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(planRewriteSchema)
  .handler(async ({ data, context }) => planRewrite(projectOf(context), data));

export const getPipelineApproval = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(issueActionSchema)
  .handler(async ({ data, context }) => approval(projectOf(context), data));

export const approvePipelinePost = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(approveSchema)
  .handler(async ({ data, context }) => approve(projectOf(context), data));

export const askPipelineChanges = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(askChangesSchema)
  .handler(async ({ data, context }) =>
    askForChanges(projectOf(context), data),
  );

export const checkPipelinePost = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(issueActionSchema)
  .handler(async ({ data, context }) => checkAgain(projectOf(context), data));
