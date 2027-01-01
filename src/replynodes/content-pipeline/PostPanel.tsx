import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { XIcon } from "@phosphor-icons/react";
import {
  fmtInt,
  IntentLabel,
  Seg,
  SkeletonRows,
} from "@/client/components/optic";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTitle,
} from "@/client/components/ui/sheet";
import { safeHttpUrl } from "@/shared/safe-url";
import { COLUMN_TITLE, historyLabel, shortDate, STATE_LABEL } from "./labels";
import { IdeaActions, PostActions, type Gate } from "./Actions";
import { PostMarkdown } from "./PostMarkdown";
import { Failed } from "./Failed";
import { Performance } from "./Performance";
import type { IdeaCard, PipelinePost, PostCard } from "./schema";
import { getPipelinePost } from "./serverFunctions";

type Tab = "details" | "performance" | "post";

/** An idea, or a post by issue number or slug with its card. */
export type Selection =
  | { idea: IdeaCard }
  | { ref: number | string; card: PostCard | null };

export function PostPanel({
  projectId,
  selected,
  gate,
  onClose,
}: {
  projectId: string;
  gate: Gate;
  /** Null while closed. */
  selected: Selection | null;
  onClose: () => void;
}) {
  // Focus starts on the panel, not on a control inside it.
  const focusRef = useRef<HTMLDivElement>(null);
  // The last selection stays in the panel while it slides closed.
  const [last, setLast] = useState(selected);
  const key = selectionKey(selected);
  if (selected && key !== selectionKey(last)) setLast(selected);
  const shown = selected ?? last;
  return (
    <Sheet
      open={selected !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        showCloseButton={false}
        initialFocus={focusRef}
        className="o-area-content-pipeline cp-panel o-thick"
      >
        <div ref={focusRef} tabIndex={-1} className="cp-focus" />
        {!shown ? null : "idea" in shown ? (
          <IdeaBody
            key={shown.idea.keyword}
            projectId={projectId}
            idea={shown.idea}
            gate={gate}
          />
        ) : (
          <PanelBody
            key={shown.ref}
            projectId={projectId}
            selected={shown.ref}
            card={shown.card}
            gate={gate}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

const selectionKey = (selection: Selection | null) =>
  !selection
    ? null
    : "idea" in selection
      ? `idea:${selection.idea.keyword}`
      : `post:${selection.ref}`;

function PanelTop({ label }: { label: string }) {
  return (
    <div className="cp-panel-top">
      <span className="cp-sub">{label}</span>
      <SheetClose
        render={
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm o-icon-btn"
            aria-label="Close"
          />
        }
      >
        <XIcon aria-hidden />
      </SheetClose>
    </div>
  );
}

function KeywordRow({
  keyword,
  intent,
  keywordDifficulty,
  searchVolume,
}: {
  keyword: string;
  intent: IdeaCard["intent"];
  keywordDifficulty: number | null;
  searchVolume: number | null;
}) {
  return (
    <div className="cp-keyword">
      <span>{keyword}</span>
      <span className="cp-sub">
        <IntentLabel intent={intent} />
        <span>KD {keywordDifficulty ?? "–"}</span>
        <span>
          {searchVolume === null ? "–" : fmtInt(searchVolume)} searches
        </span>
      </span>
    </div>
  );
}

function IdeaBody({
  projectId,
  idea,
  gate,
}: {
  projectId: string;
  idea: IdeaCard;
  gate: Gate;
}) {
  return (
    <>
      <header className="cp-panel-head">
        <PanelTop label={idea.approvedTopic ? "Approved topic" : "Idea"} />
        <SheetTitle className="cp-panel-title">
          {idea.title ?? idea.keyword}
        </SheetTitle>
      </header>
      <div className="cp-panel-body">
        <section className="cp-section">
          <h3>Keyword</h3>
          <KeywordRow {...idea} />
        </section>
        <section className="cp-section">
          <h3>Why it's suggested</h3>
          <p>{idea.why}</p>
          {idea.coveredBy ? (
            <p className="cp-warn">Already covered by “{idea.coveredBy}”</p>
          ) : null}
        </section>
        <IdeaActions projectId={projectId} keyword={idea.keyword} gate={gate} />
      </div>
    </>
  );
}

function PanelBody({
  projectId,
  selected,
  card,
  gate,
}: {
  projectId: string;
  /** An issue number or a slug. */
  selected: number | string;
  card: PostCard | null;
  gate: Gate;
}) {
  const [tab, setTab] = useState<Tab>("details");
  const query = useQuery({
    queryKey: ["contentPipelinePost", projectId, selected],
    queryFn: () => getPipelinePost({ data: { projectId, ref: selected } }),
    staleTime: 60_000,
  });
  const post = query.data;
  const liveUrl = post?.liveUrl ?? card?.liveUrl;
  const live = liveUrl ? safeHttpUrl(liveUrl) : null;
  const column =
    post?.issue?.column ?? card?.column ?? (post ? "watching" : undefined);
  const state = post?.issue?.state ?? card?.state;
  const label = [
    typeof selected === "number" ? `#${selected}` : null,
    column ? COLUMN_TITLE[column] : null,
    state && column !== "watching" ? STATE_LABEL[state] : null,
  ];

  return (
    <>
      <header className="cp-panel-head">
        <PanelTop label={label.filter(Boolean).join(" · ")} />
        <SheetTitle className="cp-panel-title">
          {post?.title ?? card?.title ?? "Post"}
        </SheetTitle>
        <div className="cp-panel-tabs">
          <Seg<Tab>
            label="Show"
            size="sm"
            value={tab}
            onChange={setTab}
            options={[
              { value: "details", label: "Details" },
              { value: "performance", label: "Performance" },
              { value: "post", label: "Post" },
            ]}
          />
          {live ? (
            <a
              className="o-btn o-btn-secondary o-sm"
              href={live}
              target="_blank"
              rel="noreferrer"
            >
              View on site
            </a>
          ) : null}
        </div>
      </header>
      <div className="cp-panel-body">
        {tab === "performance" ? (
          <Performance projectId={projectId} selected={selected} />
        ) : query.isPending ? (
          <SkeletonRows label="Loading the post" />
        ) : query.isError ? (
          <Failed
            error={query.error}
            pending={query.isFetching}
            onRetry={() => void query.refetch()}
          />
        ) : !post ? (
          <p className="cp-sub">This post isn't on GitHub any more.</p>
        ) : tab === "details" ? (
          <>
            <PostActions
              projectId={projectId}
              selected={selected}
              column={column ?? null}
              state={state ?? null}
              isOpen={post.issue?.open ?? false}
              problem={post.issue?.check === "problem"}
              small={Boolean(post.issue?.smallKind)}
              live={post.liveUrl !== null}
              gate={gate}
            />
            <Details post={post} />
          </>
        ) : (
          <PostText post={post} />
        )}
      </div>
    </>
  );
}

function Details({ post }: { post: PipelinePost }) {
  const { issue } = post;
  return (
    <>
      {issue ? (
        <section className="cp-section">
          <h3>Keywords</h3>
          {issue.keywords.length === 0 ? (
            <p className="cp-sub">
              {issue.briefUnreadable
                ? "The brief can't be read."
                : "The brief names no keyword."}
            </p>
          ) : (
            issue.keywords.map((row) => (
              <KeywordRow key={row.keyword} {...row} />
            ))
          )}
        </section>
      ) : null}
      <section className="cp-section">
        <h3>{issue ? "Draft" : "Post"}</h3>
        {post.scheduledFor ? (
          <p>Scheduled for {shortDate(post.scheduledFor)}</p>
        ) : post.publishedOn ? (
          <p>Published {shortDate(post.publishedOn)}</p>
        ) : null}
        <p>
          {post.post ? `${fmtInt(post.post.wordCount)} words` : "No text yet."}
        </p>
        {issue ? <IssueLinks issue={issue} /> : null}
      </section>
      {issue ? (
        <>
          <section className="cp-section">
            <h3>AI review</h3>
            <Review review={issue.review} />
          </section>
          <section className="cp-section">
            <h3>History</h3>
            <ul className="cp-history">
              {issue.history.map((entry) => (
                <li key={`${entry.at}${entry.label}`}>
                  <span>{historyLabel(entry.label)}</span>
                  <span className="cp-sub">{shortDate(entry.at)}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : null}
    </>
  );
}

function IssueLinks({ issue }: { issue: NonNullable<PipelinePost["issue"]> }) {
  const url = safeHttpUrl(issue.url);
  const pull = issue.pullRequest;
  const pullUrl = pull ? safeHttpUrl(pull.url) : null;
  return (
    <>
      <p>
        {pull && pullUrl ? (
          <a href={pullUrl} target="_blank" rel="noreferrer">
            Pull request #{pull.number} ({pull.state})
          </a>
        ) : (
          <span className="cp-sub">No pull request yet.</span>
        )}
      </p>
      {url ? (
        <p>
          <a href={url} target="_blank" rel="noreferrer">
            Issue #{issue.number}
          </a>
        </p>
      ) : null}
    </>
  );
}

function Review({
  review,
}: {
  review: NonNullable<PipelinePost["issue"]>["review"];
}) {
  if (!review) return <p className="cp-sub">No review yet.</p>;
  if (review.status === "unverified") {
    return (
      <p className="cp-sub">
        GitHub wouldn’t say whether the reviewer can write to the repository, so
        the review isn’t shown.
      </p>
    );
  }
  return (
    <>
      <p className={review.passed ? "cp-pass" : "cp-bad"}>
        {review.passed ? "Passed" : "Failed"}
      </p>
      <p className="cp-sub">
        {review.author} · {shortDate(review.at)} · commit {review.commit}
      </p>
      {review.outdated ? (
        <p className="cp-warn">
          This review is of an older version than the pull request’s newest.
        </p>
      ) : null}
      <ul className="cp-checks">
        {review.checks.map((check) => (
          <li key={check.name}>
            <span className={check.passed ? "cp-pass" : "cp-bad"}>
              {check.passed ? "Pass" : "Fail"}
            </span>
            <span>
              {check.name}
              <span className="cp-sub">{check.note}</span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function PostText({ post }: { post: PipelinePost }) {
  if (!post.post) {
    return <p className="cp-sub">There is no text yet.</p>;
  }
  const { title, description, markdown } = post.post;
  return (
    <>
      <section className="cp-section">
        <h3>Google preview</h3>
        <div className="cp-serp">
          {post.liveUrl ? (
            <span className="cp-serp-url">{post.liveUrl}</span>
          ) : null}
          <span className="cp-serp-title">{title}</span>
          <span className="cp-serp-text">
            {description ?? "No description: Google picks text from the page."}
          </span>
        </div>
      </section>
      <section className="cp-section">
        <h3>Text</h3>
        <PostMarkdown>{markdown}</PostMarkdown>
      </section>
    </>
  );
}
