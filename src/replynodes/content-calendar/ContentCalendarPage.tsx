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
} from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { getContentCalendar } from "@/replynodes/content-calendar/serverFunctions";
import { safeHttpUrl } from "@/shared/safe-url";
import type { ContentCalendarPost } from "@/replynodes/content-calendar/schema";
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
  planned: "Planned",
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
  } else if (result?.status === "other_site") {
    body = (
      <Panel>
        <SectionMessage
          size="page"
          icon={CalendarDotsIcon}
          title="No content plan for this project"
        >
          The content plan in this OpenSEO install is for {result.planDomain}.
          Open that site's project to see its calendar.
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
            description="The blog's publishing plan, by date: what's posted, what's scheduled and what's planned."
          />
        }
      >
        {body}
      </PageFrame>
    </div>
  );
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
    planned: inMonth.filter((post) => post.status === "planned").length,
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
            {counts.planned > 0 ? ` · ${fmtInt(counts.planned)} planned` : ""}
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
            <PostChip key={post.slug} post={post} />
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
  const href = post.liveUrl ? safeHttpUrl(post.liveUrl) : null;
  const keyword = post.keyword;
  return (
    <li className="o-cal-post" data-status={post.status}>
      {href ? (
        <a
          className="o-cal-post-title"
          href={href}
          target="_blank"
          rel="noreferrer"
          title={`${post.title} (opens the live post)`}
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
