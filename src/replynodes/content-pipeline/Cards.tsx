import { fmtCompact, fmtDecimal } from "@/client/components/optic";
import { safeHttpUrl } from "@/shared/safe-url";
import { shortDate, STATE_LABEL } from "./labels";
import type { AgeNote, IdeaCard, PostCard } from "./schema";

// The board's two kinds of card.

const AGE_NOTE: Record<AgeNote, string> = {
  first_numbers: "First numbers in about 3 days",
  too_early: "Too early to judge",
};

export function Idea({ idea, onOpen }: { idea: IdeaCard; onOpen: () => void }) {
  return (
    <li className="cp-card cp-open">
      <button type="button" className="cp-title" onClick={onOpen}>
        {idea.title ?? idea.keyword}
      </button>
      {idea.title ? <span className="cp-sub">{idea.keyword}</span> : null}
      <span className="cp-sub">{idea.why}</span>
      {idea.coveredBy ? (
        <span className="cp-warn">Already covered by “{idea.coveredBy}”</span>
      ) : null}
    </li>
  );
}

export function Post({ post, onOpen }: { post: PostCard; onOpen: () => void }) {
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
      {post.number ? (
        <span className="cp-sub">
          #{post.number}
          {post.state && post.column !== "watching"
            ? ` · ${STATE_LABEL[post.state]}`
            : ""}
          {post.smallKind === "fix" ? " · Small fix" : ""}
          {post.smallKind === "edit" ? " · Owner edit" : ""}
          {post.check === "ok" ? " · Check passed" : ""}
        </span>
      ) : post.publishedOn && !post.scheduledFor ? (
        <span className="cp-sub">Published {shortDate(post.publishedOn)}</span>
      ) : null}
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
      {post.ageNote ? (
        <span className="cp-sub">{AGE_NOTE[post.ageNote]}</span>
      ) : null}
      {post.slugUnknown ? (
        <span className="cp-warn">
          No slug found in its brief or pull request: no numbers or link
        </span>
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
