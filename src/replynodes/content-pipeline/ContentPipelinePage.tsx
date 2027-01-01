import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowClockwiseIcon,
  GithubLogoIcon,
  KanbanIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { cn } from "cn";
import {
  Btn,
  fmtCompact,
  fmtDecimal,
  fmtInt,
  PageFrame,
  PageHead,
  Panel,
  PanelHead,
  SectionMessage,
} from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { safeHttpUrl } from "@/shared/safe-url";
import { COLUMN_TITLE, shortDate, STATE_LABEL } from "./labels";
import { PostPanel } from "./PostPanel";
import type { Column, IdeaCard, PipelineBoard, PostCard } from "./schema";
import { getPipelineBoard } from "./serverFunctions";

type Board = Extract<PipelineBoard, { status: "ok" }>;

const COLUMNS: Column[] = ["drafting", "review", "approval", "watching"];

const EMPTY: Record<"ideas" | Column, string> = {
  ideas: "No saved keyword or approved topic is waiting for a post.",
  drafting: "Nothing is being drafted.",
  review: "Nothing is in review.",
  approval: "Nothing is waiting for you.",
  watching: "No post is live yet.",
};

export function ContentPipelinePage({
  projectId,
  openPost,
}: {
  projectId: string;
  openPost: number | undefined;
}) {
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ["contentPipeline", projectId],
    queryFn: () => getPipelineBoard({ data: { projectId } }),
    staleTime: 60_000,
  });
  const result = query.data;
  const board = result?.status === "ok" ? result : null;
  const setPost = (post: number | undefined) =>
    void navigate({
      to: "/p/$projectId/pipeline",
      params: { projectId },
      search: post ? { post } : {},
      replace: post === undefined,
    });

  const retry = (
    <Btn
      size="sm"
      pending={query.isFetching}
      icon={<ArrowClockwiseIcon aria-hidden />}
      onClick={() => void query.refetch()}
    >
      Try again
    </Btn>
  );

  let body;
  if (query.isError && !result) {
    body = (
      <Panel>
        <SectionMessage
          icon={WarningIcon}
          tone="bad"
          title="Couldn't load the board"
          actions={retry}
        >
          {getStandardErrorMessage(query.error, "Something went wrong.")}
        </SectionMessage>
      </Panel>
    );
  } else if (result && result.status !== "ok") {
    body = (
      <Panel>
        {result.status === "github_error" ? (
          <SectionMessage
            icon={WarningIcon}
            tone="bad"
            title="Couldn't read GitHub"
            actions={retry}
          >
            {result.message}
          </SectionMessage>
        ) : result.status === "not_set_up" ? (
          <SectionMessage
            size="page"
            icon={GithubLogoIcon}
            title="The Content Pipeline isn't set up"
          >
            Set {result.missing.join(" and ")} on the server, then reload this
            page. The token needs read access to that repository's issues, pull
            requests and contents.
          </SectionMessage>
        ) : result.status === "unavailable" ? (
          <SectionMessage
            size="page"
            icon={KanbanIcon}
            title="The Content Pipeline isn't available here"
          >
            It works on self-hosted installs only.
          </SectionMessage>
        ) : (
          <SectionMessage
            size="page"
            icon={KanbanIcon}
            title="No content pipeline for this project"
          >
            The pipeline in this OpenSEO install is for {result.domain}. Open
            that site's project to see it.
          </SectionMessage>
        )}
      </Panel>
    );
  } else {
    body = (
      <>
        {board ? (
          <BoardNotes projectId={projectId} board={board} />
        ) : (
          <span className="o-sr" role="status">
            Loading the board
          </span>
        )}
        <div className="cp-board" aria-busy={board === null || undefined}>
          <ColumnPanel
            id="ideas"
            count={board?.ideaTotal ?? null}
            empty={board?.ideas.length === 0}
            note={
              board && board.ideaTotal > board.ideas.length
                ? `Showing the first ${board.ideas.length}.`
                : null
            }
          >
            {board?.ideas.map((idea) => (
              <Idea key={idea.keyword} idea={idea} />
            ))}
          </ColumnPanel>
          {COLUMNS.map((column) => {
            const posts = board?.posts.filter((post) => post.column === column);
            return (
              <ColumnPanel
                key={column}
                id={column}
                count={posts?.length ?? null}
                empty={posts?.length === 0}
                note={
                  column === "drafting" && board ? (
                    <span
                      className={cn(
                        board.drafts >= board.maxDrafts && "cp-full",
                      )}
                    >
                      {board.drafts} of {board.maxDrafts} drafts
                    </span>
                  ) : null
                }
              >
                {posts?.map((post) => (
                  <Post
                    key={post.number}
                    post={post}
                    onOpen={() => setPost(post.number)}
                  />
                ))}
              </ColumnPanel>
            );
          })}
        </div>
      </>
    );
  }

  return (
    <div className="o-area-content-pipeline">
      <PageFrame
        head={
          <PageHead
            title="Content Pipeline"
            description="Each post from idea to results, read from GitHub."
          />
        }
      >
        {body}
      </PageFrame>
      <PostPanel
        projectId={projectId}
        issueNumber={board ? openPost : undefined}
        card={board?.posts.find((post) => post.number === openPost) ?? null}
        onClose={() => setPost(undefined)}
      />
    </div>
  );
}

function BoardNotes({ projectId, board }: { projectId: string; board: Board }) {
  if (board.searchConsole === "ok" && !board.topicsUnreadable) return null;
  return (
    <p className="cp-notes">
      {board.searchConsole === "not_connected" ? (
        <span>
          <Link to="/p/$projectId/search-performance" params={{ projectId }}>
            Connect Search Console
          </Link>{" "}
          to see views, clicks and position on live posts.
        </span>
      ) : board.searchConsole === "error" ? (
        <span>
          Search Console didn't answer, so live posts show no numbers.
        </span>
      ) : null}
      {board.topicsUnreadable ? (
        <span>
          content/strategy/seo-topics.yaml couldn't be read, so Ideas shows
          saved keywords only.
        </span>
      ) : null}
    </p>
  );
}

function ColumnPanel({
  id,
  count,
  empty = false,
  note,
  children,
}: {
  id: "ideas" | Column;
  count: number | null;
  empty?: boolean;
  note?: React.ReactNode;
  children: React.ReactNode;
}) {
  const titleId = `cp-${id}`;
  return (
    <Panel className="cp-column" labelledBy={titleId}>
      <PanelHead
        id={titleId}
        title={COLUMN_TITLE[id]}
        count={count === null ? null : fmtInt(count)}
      />
      {note ? <p className="cp-note">{note}</p> : null}
      {count === null ? (
        <ul className="cp-cards" aria-hidden>
          {[0, 1].map((ghost) => (
            <li key={ghost} className="cp-card cp-ghost">
              <span className="o-ghost" />
              <span className="o-ghost" />
            </li>
          ))}
        </ul>
      ) : empty ? (
        <p className="cp-empty">{EMPTY[id]}</p>
      ) : (
        <ul className="cp-cards">{children}</ul>
      )}
    </Panel>
  );
}

function Idea({ idea }: { idea: IdeaCard }) {
  return (
    <li className="cp-card">
      <span className="cp-title">{idea.title ?? idea.keyword}</span>
      {idea.title ? <span className="cp-sub">{idea.keyword}</span> : null}
      <span className="cp-sub">{idea.why}</span>
      {idea.coveredBy ? (
        <span className="cp-warn">Already covered by “{idea.coveredBy}”</span>
      ) : null}
    </li>
  );
}

function Post({ post, onOpen }: { post: PostCard; onOpen: () => void }) {
  const live = post.liveUrl ? safeHttpUrl(post.liveUrl) : null;
  const { stats, rewrite } = post;
  return (
    <li className="cp-card cp-open">
      {post.check === "problem" ? (
        <span className="cp-bad">Published with a problem</span>
      ) : null}
      <button type="button" className="cp-title" onClick={onOpen}>
        {post.title}
      </button>
      <span className="cp-sub">
        #{post.number}
        {post.state && post.column !== "watching"
          ? ` · ${STATE_LABEL[post.state]}`
          : ""}
        {post.smallKind === "fix" ? " · Small fix" : ""}
        {post.smallKind === "edit" ? " · Owner edit" : ""}
        {post.check === "ok" ? " · Check passed" : ""}
      </span>
      {post.keyword ? <span className="cp-sub">{post.keyword}</span> : null}
      {post.briefUnreadable ? (
        <span className="cp-warn">Brief can’t be read</span>
      ) : null}
      {post.scheduledFor ? (
        <span className="cp-sub">
          Scheduled for {shortDate(post.scheduledFor)}
        </span>
      ) : null}
      {stats ? (
        <dl className="cp-stats">
          <div title="Times shown in Google search, last 28 days">
            <dt>Views</dt>
            <dd>{fmtCompact(stats.views)}</dd>
          </div>
          <div>
            <dt>Clicks</dt>
            <dd>{fmtCompact(stats.clicks)}</dd>
          </div>
          <div>
            <dt>Position</dt>
            <dd>
              {stats.position === null ? "–" : fmtDecimal(stats.position)}
            </dd>
          </div>
        </dl>
      ) : null}
      {rewrite ? (
        <span className="cp-rewrite">
          <b>Rewritten {shortDate(rewrite.date)}</b>
          <span>Why: {rewrite.why}</span>
          <span>Changed: {rewrite.changed}</span>
          {rewrite.before ? <span>Before: {rewrite.before}</span> : null}
        </span>
      ) : null}
      {live ? (
        <a className="cp-link" href={live} target="_blank" rel="noreferrer">
          View on site
        </a>
      ) : null}
    </li>
  );
}
