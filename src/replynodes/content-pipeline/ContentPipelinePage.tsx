import { useState } from "react";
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
  fmtInt,
  PageFrame,
  PageHead,
  Panel,
  PanelHead,
  SectionMessage,
} from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { COLUMN_TITLE } from "./labels";
import { Idea, Post } from "./Cards";
import type { Gate } from "./Actions";
import { PostPanel, type Selection } from "./PostPanel";
import type { Column, PipelineBoard, PipelineSearch } from "./schema";
import { getPipelineBoard } from "./serverFunctions";

type Board = Extract<PipelineBoard, { status: "ok" }> & {
  /** Why the last refresh failed, while an older board stays up. */
  refreshError?: string;
};

const COLUMNS: Column[] = ["drafting", "review", "approval", "watching"];

/** Watching shows this many cards until "Show all". */
const WATCHING_SHOWN = 10;
const REFRESH_MS = 5 * 60_000;

const EMPTY: Record<"ideas" | Column, string> = {
  ideas: "No saved keyword or approved topic is waiting for a post.",
  drafting: "Nothing is being drafted.",
  review: "Nothing is in review.",
  approval: "Nothing is waiting for you.",
  watching: "No post is live yet.",
};

export function ContentPipelinePage({
  projectId,
  open,
}: {
  projectId: string;
  /** What the side panel shows. */
  open: PipelineSearch;
}) {
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ["contentPipeline", projectId],
    // A refresh that GitHub fails keeps the board already on screen.
    queryFn: async ({ client, queryKey }) => {
      const next = await getPipelineBoard({ data: { projectId } });
      const shown = client.getQueryData<PipelineBoard>(queryKey);
      return next.status === "github_error" && shown?.status === "ok"
        ? { ...shown, refreshError: next.message }
        : next;
    },
    staleTime: 60_000,
    // TanStack Query skips the interval while the page is hidden.
    refetchInterval: REFRESH_MS,
  });
  const result = query.data;
  const board = result?.status === "ok" ? result : null;
  const [showAll, setShowAll] = useState(false);
  const show = (search: PipelineSearch) =>
    void navigate({
      to: "/p/$projectId/pipeline",
      params: { projectId },
      search,
      replace: Object.keys(search).length === 0,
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
            requests and contents, and write access for the buttons.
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
              <Idea
                key={idea.keyword}
                idea={idea}
                onOpen={() => show({ idea: idea.keyword })}
              />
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
                {(column === "watching" && !showAll
                  ? posts?.slice(0, WATCHING_SHOWN)
                  : posts
                )?.map((post) => (
                  <Post
                    key={post.number ?? post.slug}
                    post={post}
                    onOpen={() =>
                      show(
                        post.number
                          ? { post: post.number }
                          : { slug: post.slug ?? undefined },
                      )
                    }
                  />
                ))}
                {column === "watching" &&
                posts &&
                posts.length > WATCHING_SHOWN ? (
                  <li className="cp-card">
                    <button
                      type="button"
                      className="o-btn o-btn-quiet o-sm"
                      onClick={() => setShowAll(!showAll)}
                    >
                      {showAll ? "Show fewer" : `Show all ${posts.length}`}
                    </button>
                  </li>
                ) : null}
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
        selected={board ? selection(board, open) : null}
        gate={gateOf(board)}
        onClose={() => show({})}
      />
    </div>
  );
}

function gateOf(board: Board | null): Gate {
  const full = board && board.drafts >= board.maxDrafts;
  return {
    canWrite: board?.noWrite === null,
    atLimit: full
      ? `You're at the draft limit: ${board.drafts} of ${board.maxDrafts} drafts.`
      : null,
  };
}

function selection(board: Board, open: PipelineSearch): Selection | null {
  if (open.idea) {
    const idea = board.ideas.find((entry) => entry.keyword === open.idea);
    return idea ? { idea } : null;
  }
  const ref = open.post ?? open.slug;
  if (ref === undefined) return null;
  const card = board.posts.find((post) =>
    open.post ? post.number === ref : post.slug === ref,
  );
  return { ref, card: card ?? null };
}

function BoardNotes({ projectId, board }: { projectId: string; board: Board }) {
  const { searchConsole, topicsUnreadable, refreshError, noWrite } = board;
  if (
    searchConsole === "ok" &&
    !topicsUnreadable &&
    !refreshError &&
    !noWrite
  ) {
    return null;
  }
  return (
    <p className="cp-notes">
      {noWrite ? <span>Buttons are hidden. {noWrite}</span> : null}
      {refreshError ? (
        <span role="status">
          The board couldn’t refresh, so this is the last one read.{" "}
          {refreshError}
        </span>
      ) : null}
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
