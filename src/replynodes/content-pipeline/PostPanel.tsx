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
import { PostMarkdown } from "./PostMarkdown";
import { Failed } from "./Failed";
import { Performance } from "./Performance";
import type { PipelinePost, PostCard } from "./schema";
import { getPipelinePost } from "./serverFunctions";

type Tab = "details" | "performance" | "post";

export function PostPanel({
  projectId,
  issueNumber,
  card,
  onClose,
}: {
  projectId: string;
  /** Undefined while closed. */
  issueNumber: number | undefined;
  card: PostCard | null;
  onClose: () => void;
}) {
  // Focus starts on the panel, not on a control inside it.
  const focusRef = useRef<HTMLDivElement>(null);
  // The last post stays in the panel while it slides closed.
  const [last, setLast] = useState(issueNumber);
  if (issueNumber && issueNumber !== last) setLast(issueNumber);
  const shown = issueNumber ?? last;
  return (
    <Sheet
      open={issueNumber !== undefined}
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
        {shown ? (
          <PanelBody
            key={shown}
            projectId={projectId}
            issueNumber={shown}
            card={card}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function PanelBody({
  projectId,
  issueNumber,
  card,
}: {
  projectId: string;
  issueNumber: number;
  card: PostCard | null;
}) {
  const [tab, setTab] = useState<Tab>("details");
  const query = useQuery({
    queryKey: ["contentPipelinePost", projectId, issueNumber],
    queryFn: () => getPipelinePost({ data: { projectId, issueNumber } }),
    staleTime: 60_000,
  });
  const post = query.data;
  const liveUrl = post?.liveUrl ?? card?.liveUrl;
  const live = liveUrl ? safeHttpUrl(liveUrl) : null;
  const column = post?.column ?? card?.column;
  const state = post?.state ?? card?.state;

  return (
    <>
      <header className="cp-panel-head">
        <div className="cp-panel-top">
          <span className="cp-sub">
            #{issueNumber}
            {column ? ` · ${COLUMN_TITLE[column]}` : ""}
            {state && column !== "watching" ? ` · ${STATE_LABEL[state]}` : ""}
          </span>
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
          <Performance projectId={projectId} issueNumber={issueNumber} />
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
          <Details post={post} />
        ) : (
          <PostText post={post} />
        )}
      </div>
    </>
  );
}

function Details({ post }: { post: PipelinePost }) {
  const issue = safeHttpUrl(post.issueUrl);
  const pull = post.pullRequest;
  const pullUrl = pull ? safeHttpUrl(pull.url) : null;
  return (
    <>
      <section className="cp-section">
        <h3>Keywords</h3>
        {post.keywords.length === 0 ? (
          <p className="cp-sub">
            {post.briefUnreadable
              ? "The brief can't be read."
              : "The brief names no keyword."}
          </p>
        ) : (
          post.keywords.map((row) => (
            <div key={row.keyword} className="cp-keyword">
              <span>{row.keyword}</span>
              <span className="cp-sub">
                <IntentLabel intent={row.intent} />
                <span>KD {row.keywordDifficulty ?? "–"}</span>
                <span>
                  {row.searchVolume === null ? "–" : fmtInt(row.searchVolume)}{" "}
                  searches
                </span>
              </span>
            </div>
          ))
        )}
      </section>
      <section className="cp-section">
        <h3>Draft</h3>
        {post.scheduledFor ? (
          <p>Scheduled for {shortDate(post.scheduledFor)}</p>
        ) : null}
        <p>
          {post.post ? `${fmtInt(post.post.wordCount)} words` : "No text yet."}
        </p>
        <p>
          {pull && pullUrl ? (
            <a href={pullUrl} target="_blank" rel="noreferrer">
              Pull request #{pull.number} ({pull.state})
            </a>
          ) : (
            <span className="cp-sub">No pull request yet.</span>
          )}
        </p>
        {issue ? (
          <p>
            <a href={issue} target="_blank" rel="noreferrer">
              Issue #{post.number}
            </a>
          </p>
        ) : null}
      </section>
      <section className="cp-section">
        <h3>AI review</h3>
        <Review review={post.review} />
      </section>
      <section className="cp-section">
        <h3>History</h3>
        <ul className="cp-history">
          {post.history.map((entry) => (
            <li key={`${entry.at}${entry.label}`}>
              <span>{historyLabel(entry.label)}</span>
              <span className="cp-sub">{shortDate(entry.at)}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function Review({ review }: { review: PipelinePost["review"] }) {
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
