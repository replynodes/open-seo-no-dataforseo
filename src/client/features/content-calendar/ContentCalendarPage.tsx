import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowClockwiseIcon,
  CalendarDotsIcon,
  CaretLeftIcon,
  CaretRightIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { cn } from "cn";
import {
  Btn,
  btnClass,
  fmtInt,
  PageFrame,
  PageHead,
  Panel,
  PanelHead,
  SectionMessage,
  StartSteps,
} from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { getContentCalendar } from "@/serverFunctions/contentCalendar";
import { safeHttpUrl } from "@/shared/safe-url";
import type {
  ContentCalendarPost,
  ContentCalendarResult,
} from "@/types/schemas/contentCalendar";
import {
  dayLabel,
  localToday,
  monthGrid,
  monthLabel,
  monthOf,
  shiftMonth,
  WEEKDAYS,
} from "./calendarMonth";

/** A day shows this many posts before "+N more". */
const POSTS_PER_DAY = 3;

const STATUS_LABEL: Record<ContentCalendarPost["status"], string> = {
  posted: "Posted",
  scheduled: "Scheduled",
  draft: "Draft",
};

export function ContentCalendarPage({
  projectId,
  month: monthParam,
}: {
  projectId: string;
  month: string | undefined;
}) {
  const calendarQuery = useQuery({
    queryKey: ["contentCalendar", projectId],
    queryFn: () => getContentCalendar({ data: { projectId } }),
  });
  const result = calendarQuery.data;

  let body;
  if (calendarQuery.isError && !result) {
    body = (
      <Panel>
        <SectionMessage
          icon={WarningIcon}
          tone="bad"
          title="Couldn't load the calendar"
          actions={
            <RetryButton
              pending={calendarQuery.isFetching}
              onClick={() => void calendarQuery.refetch()}
            />
          }
        >
          {getStandardErrorMessage(
            calendarQuery.error,
            "Something went wrong.",
          )}
        </SectionMessage>
      </Panel>
    );
  } else if (result?.status === "not_configured") {
    body = <CalendarSetup />;
  } else if (result?.status === "error") {
    body = (
      <Panel>
        <SectionMessage
          icon={WarningIcon}
          tone="bad"
          title={errorTitle(result)}
          actions={
            <RetryButton
              pending={calendarQuery.isFetching}
              onClick={() => void calendarQuery.refetch()}
            />
          }
        >
          {errorBody(result)}
        </SectionMessage>
      </Panel>
    );
  } else {
    body = (
      <CalendarPanel
        projectId={projectId}
        month={monthParam ?? monthOf(result?.today ?? localToday())}
        today={result?.today ?? null}
        timeZone={result?.timeZone ?? null}
        posts={result?.posts ?? null}
      />
    );
  }

  return (
    <div className="o-area-content-calendar">
      <PageFrame
        head={
          <PageHead
            title="Content Calendar"
            description="Blog posts from your site's GitHub repo, by date: what's posted and what's scheduled."
          />
        }
      >
        {body}
      </PageFrame>
    </div>
  );
}

function errorTitle(
  result: Extract<ContentCalendarResult, { status: "error" }>,
) {
  switch (result.reason) {
    case "unauthorized":
      return "GitHub didn't accept the token";
    case "not_found":
      return "Couldn't find the posts folder";
    case "unavailable":
      return "GitHub didn't answer";
  }
}

function errorBody(
  result: Extract<ContentCalendarResult, { status: "error" }>,
) {
  switch (result.reason) {
    case "unauthorized":
      return `Check that CONTENT_CALENDAR_GITHUB_TOKEN is current and can read the contents of ${result.repo}.`;
    case "not_found":
      return `Check CONTENT_CALENDAR_GITHUB_REPO, the branch and the posts folder, and that the token can read ${result.repo}.`;
    case "unavailable":
      return "The request to GitHub failed or timed out. Try again in a minute.";
  }
}

function RetryButton({
  pending,
  onClick,
}: {
  pending: boolean;
  onClick: () => void;
}) {
  return (
    <Btn
      size="sm"
      pending={pending}
      icon={<ArrowClockwiseIcon aria-hidden />}
      onClick={onClick}
    >
      Try again
    </Btn>
  );
}

function CalendarSetup() {
  return (
    <Panel>
      <SectionMessage
        size="page"
        icon={CalendarDotsIcon}
        title="Connect your blog's GitHub repo"
      >
        The calendar reads your posts' dates straight from the repo, so a
        published post dated today or earlier shows as posted and a later one as
        scheduled. Set these on the server and restart it.
      </SectionMessage>
      <StartSteps
        steps={[
          {
            title: "Repo and token",
            body: "CONTENT_CALENDAR_GITHUB_REPO (owner/name) and CONTENT_CALENDAR_GITHUB_TOKEN, a token that can read the repo's contents.",
          },
          {
            title: "Where posts live",
            body: "CONTENT_CALENDAR_POSTS_PATH (default content/blog) and CONTENT_CALENDAR_GITHUB_BRANCH (default main).",
          },
          {
            title: "Links and days",
            body: "CONTENT_CALENDAR_POST_URL, like https://example.com/blog/{slug}/, and CONTENT_CALENDAR_TIME_ZONE (default UTC).",
          },
        ]}
      />
    </Panel>
  );
}

function CalendarPanel({
  projectId,
  month,
  today,
  timeZone,
  posts,
}: {
  projectId: string;
  month: string;
  today: string | null;
  timeZone: string | null;
  /** Null while the posts load. */
  posts: ContentCalendarPost[] | null;
}) {
  const days = useMemo(() => monthGrid(month), [month]);
  const byDay = useMemo(() => {
    const map = new Map<string, ContentCalendarPost[]>();
    for (const post of posts ?? []) {
      const list = map.get(post.date);
      if (list) list.push(post);
      else map.set(post.date, [post]);
    }
    return map;
  }, [posts]);
  const inMonth = (posts ?? []).filter((post) => monthOf(post.date) === month);
  const counts = {
    posted: inMonth.filter((post) => post.status === "posted").length,
    scheduled: inMonth.filter((post) => post.status === "scheduled").length,
    draft: inMonth.filter((post) => post.status === "draft").length,
  };

  return (
    <Panel className="o-cal" labelledBy="o-cal-title">
      <PanelHead
        id="o-cal-title"
        title={monthLabel(month)}
        count={posts ? fmtInt(inMonth.length) : null}
        actions={
          <div className="o-cal-nav">
            <Link
              className={cn(btnClass("quiet", "sm"), "o-icon-btn")}
              to="/p/$projectId/calendar"
              params={{ projectId }}
              search={{ month: shiftMonth(month, -1) }}
              aria-label="Previous month"
            >
              <CaretLeftIcon aria-hidden />
            </Link>
            <Link
              className={btnClass("secondary", "sm")}
              to="/p/$projectId/calendar"
              params={{ projectId }}
              search={{}}
            >
              This month
            </Link>
            <Link
              className={cn(btnClass("quiet", "sm"), "o-icon-btn")}
              to="/p/$projectId/calendar"
              params={{ projectId }}
              search={{ month: shiftMonth(month, 1) }}
              aria-label="Next month"
            >
              <CaretRightIcon aria-hidden />
            </Link>
          </div>
        }
      >
        {posts ? (
          <span
            className="o-cal-summary"
            title={timeZone ? `Days are in ${timeZone}` : undefined}
          >
            {fmtInt(counts.posted)} posted · {fmtInt(counts.scheduled)}{" "}
            scheduled
            {counts.draft > 0 ? ` · ${fmtInt(counts.draft)} drafts` : ""}
          </span>
        ) : (
          <span className="o-sr" role="status">
            Loading posts
          </span>
        )}
      </PanelHead>
      {posts && inMonth.length === 0 ? (
        <p className="o-cal-none">No posts dated in {monthLabel(month)}.</p>
      ) : null}
      <div className="o-cal-grid" aria-busy={posts === null || undefined}>
        {WEEKDAYS.map((weekday) => (
          <div key={weekday} className="o-cal-weekday" aria-hidden>
            {weekday}
          </div>
        ))}
        {days.map(({ day, inMonth: isInMonth }) => (
          <CalendarDay
            key={day}
            day={day}
            inMonth={isInMonth}
            isToday={day === today}
            posts={byDay.get(day) ?? []}
          />
        ))}
      </div>
    </Panel>
  );
}

function CalendarDay({
  day,
  inMonth,
  isToday,
  posts,
}: {
  day: string;
  inMonth: boolean;
  isToday: boolean;
  posts: ContentCalendarPost[];
}) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? posts : posts.slice(0, POSTS_PER_DAY);
  const hidden = posts.length - shown.length;
  return (
    <div
      role="group"
      className={cn(
        "o-cal-day",
        !inMonth && "o-cal-out",
        isToday && "o-cal-today",
        posts.length === 0 && "o-cal-empty",
      )}
      aria-label={`${dayLabel(day)}: ${posts.length} post${posts.length === 1 ? "" : "s"}`}
    >
      <div className="o-cal-date">
        <span className="o-cal-date-long">{dayLabel(day)}</span>
        <span className="o-cal-date-short" aria-hidden>
          {Number(day.slice(8))}
        </span>
      </div>
      {shown.length > 0 ? (
        <ul className="o-cal-posts">
          {shown.map((post) => (
            <PostChip key={post.sourceUrl} post={post} />
          ))}
        </ul>
      ) : null}
      {hidden > 0 || expanded ? (
        <button
          type="button"
          className="o-cal-more"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show fewer" : `+${hidden} more`}
        </button>
      ) : null}
    </div>
  );
}

function PostChip({ post }: { post: ContentCalendarPost }) {
  const href = safeHttpUrl(post.liveUrl ?? post.sourceUrl);
  const keyword = post.keyword;
  return (
    <li className="o-cal-post" data-status={post.status}>
      {href ? (
        <a
          className="o-cal-post-title"
          href={href}
          target="_blank"
          rel="noreferrer"
          title={
            post.liveUrl
              ? `${post.title} (opens the live post)`
              : `${post.title} (opens the file on GitHub)`
          }
        >
          {post.title}
        </a>
      ) : (
        <span className="o-cal-post-title">{post.title}</span>
      )}
      <span className="o-cal-post-meta">
        <span className="o-cal-status">{STATUS_LABEL[post.status]}</span>
        {keyword ? (
          <span className="o-cal-kw" title={`Keyword: ${keyword.keyword}`}>
            <span className="o-cal-kw-text">{keyword.keyword}</span>
            <span className="o-tnum">
              {keyword.searchVolume != null
                ? fmtInt(keyword.searchVolume)
                : "–"}
              {keyword.keywordDifficulty != null
                ? ` · KD ${keyword.keywordDifficulty}`
                : ""}
            </span>
          </span>
        ) : null}
      </span>
    </li>
  );
}
