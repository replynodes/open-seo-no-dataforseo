import { useMemo, useState } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { CheckCircleIcon, ListChecksIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  fmtInt,
  PageFrame,
  PageHead,
  Panel,
  PanelHead,
  SectionMessage,
  Seg,
  type GridColumn,
  type GridSort,
} from "@/client/components/optic";
import { ConnectSearchConsole } from "@/client/features/search-performance/Connect";
import {
  formatCount,
  formatCtr,
  formatPosition,
  PageLink,
} from "@/client/features/search-performance/SearchPerformanceColumns";
import { RANGE_LABELS } from "@/client/features/search-performance/ScopeBar";
import {
  ErrorStrip,
  nextSort,
  sortRows,
} from "@/client/features/search-performance/tableParts";
import type { FixReason } from "@/replynodes/fix-queue/fixQueue";
import { getFixQueue } from "@/replynodes/fix-queue/serverFunctions";
import {
  SEARCH_PERFORMANCE_RANGES,
  type SearchPerformanceDateRange,
} from "@/types/schemas/search-performance";
import { useDonePages } from "./useDonePages";

type FixQueueItem = Extract<
  Awaited<ReturnType<typeof getFixQueue>>,
  { connected: true }
>["items"][number];

const REASON_LABEL: Record<FixReason, string> = {
  low_ctr: "Low CTR",
  striking_distance: "Striking distance",
  declining: "Declining",
};

const REASON_ACTION: Record<FixReason, string> = {
  low_ctr:
    "Rewrite the title and meta description so they match the top queries.",
  striking_distance:
    "Answer the top queries more fully on the page and add internal links to it.",
  declining:
    "Refresh the content, and check the page still ranks for its main query.",
};

const REASON_HELP: Record<FixReason, string> = {
  low_ctr: "Clicked far less than its position usually earns.",
  striking_distance: "Ranks 5 to 20, close to the top results.",
  declining:
    "Lost 40% or more of its impressions or clicks against the period before.",
};

function fixQueueQueryOptions(
  projectId: string,
  dateRange: SearchPerformanceDateRange,
) {
  return queryOptions({
    queryKey: ["fixQueue", projectId, dateRange],
    queryFn: () => getFixQueue({ data: { projectId, dateRange } }),
  });
}

function itemValue(row: FixQueueItem, field: string) {
  if (field === "clicks") return row.clicks;
  if (field === "impressions") return row.impressions;
  if (field === "ctr") return row.ctr;
  if (field === "position") return row.position;
  return row.potentialClicks;
}

function PageCell({ row }: { row: FixQueueItem }) {
  return (
    <span className="fq-page">
      <PageLink url={row.page} />
      {row.topQueries.length > 0 ? (
        <span className="fq-queries">
          {row.topQueries.map((query) => (
            <span key={query.query} className="fq-query" title={query.query}>
              {query.query}
              <span className="fq-query-pos">
                {formatPosition(query.position)}
              </span>
            </span>
          ))}
        </span>
      ) : null}
    </span>
  );
}

function FixCell({ row }: { row: FixQueueItem }) {
  const [first] = row.reasons;
  return (
    <span className="fq-fix">
      <span className="fq-reasons">
        {row.reasons.map((reason) => (
          <span
            key={reason}
            className="o-chip fq-reason"
            data-reason={reason}
            title={REASON_HELP[reason]}
          >
            {REASON_LABEL[reason]}
          </span>
        ))}
      </span>
      <span className="fq-action">{REASON_ACTION[first]}</span>
    </span>
  );
}

function columns(): GridColumn<FixQueueItem>[] {
  return [
    {
      id: "page",
      header: "Page and top queries",
      width: "minmax(220px, 2fr)",
      cell: (row) => <PageCell row={row} />,
    },
    {
      id: "fix",
      header: "Suggested fix",
      width: "minmax(220px, 2fr)",
      cell: (row) => <FixCell row={row} />,
      hideBelow: 760,
    },
    {
      id: "potential",
      header: "Potential",
      help: "Rough extra clicks over the period if the first fix works, from a typical click rate for each position.",
      width: "92px",
      align: "end",
      sortable: true,
      cell: (row) =>
        row.potentialClicks < 0.5
          ? "<1"
          : `+${formatCount(row.potentialClicks)}`,
    },
    {
      id: "impressions",
      header: "Impr.",
      width: "80px",
      align: "end",
      sortable: true,
      cell: (row) => formatCount(row.impressions),
    },
    {
      id: "clicks",
      header: "Clicks",
      width: "72px",
      align: "end",
      sortable: true,
      cell: (row) => formatCount(row.clicks),
      hideBelow: 640,
    },
    {
      id: "ctr",
      header: "CTR",
      width: "72px",
      align: "end",
      sortable: true,
      cell: (row) => formatCtr(row.ctr),
      hideBelow: 900,
    },
    {
      id: "position",
      header: "Pos.",
      width: "64px",
      align: "end",
      sortable: true,
      cell: (row) =>
        row.position === null ? "–" : formatPosition(row.position),
      hideBelow: 640,
    },
  ];
}

/**
 * The fix queue: the site's pages worth working on next, from Search Console.
 * Each row says why (low CTR for its position, striking distance, declining),
 * the fix for its biggest reason, and its top queries. Marking a page done
 * moves it to the Done list in this browser.
 */
export function FixQueuePage({
  projectId,
  range,
  onRangeChange,
}: {
  projectId: string;
  range: SearchPerformanceDateRange;
  onRangeChange: (range: SearchPerformanceDateRange) => void;
}) {
  const query = useQuery({
    ...fixQueueQueryOptions(projectId, range),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === projectId ? previous : undefined,
  });
  const { done, markDone, reopen } = useDonePages(projectId);
  const [view, setView] = useState<"open" | "done">("open");
  const [sort, setSort] = useState<GridSort>({
    field: "potential",
    dir: "desc",
  });
  const gridColumns = useMemo(() => columns(), []);

  const data = query.data?.connected ? query.data : null;
  const notConnected = query.data?.connected === false;
  const items = useMemo(() => data?.items ?? [], [data]);
  const openItems = items.filter((item) => !done[item.page]);
  const doneItems = items.filter((item) => done[item.page]);
  const shown = sortRows(
    view === "open" ? openItems : doneItems,
    sort,
    itemValue,
  );
  const potential = openItems.reduce(
    (sum, item) => sum + item.potentialClicks,
    0,
  );

  const rangeControl = (
    <Seg
      label="Date range"
      size="sm"
      value={range}
      onChange={onRangeChange}
      options={SEARCH_PERFORMANCE_RANGES.map((value) => ({
        value,
        label: RANGE_LABELS[value],
      }))}
    />
  );

  return (
    <div className="o-area-search-performance sp-root">
      <PageFrame
        head={
          <PageHead
            title="Fix Queue"
            description="Pages to work on next, from Search Console: low click rate, close to page one, or losing traffic."
            actions={notConnected ? null : rangeControl}
          />
        }
      >
        {notConnected ? (
          <ConnectSearchConsole projectId={projectId} />
        ) : (
          <Panel labelledBy="fq-title">
            <PanelHead
              id="fq-title"
              title={view === "open" ? "To fix" : "Done"}
              count={data ? fmtInt(shown.length) : null}
              actions={
                <Seg
                  label="Show"
                  size="sm"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: "open", label: "To fix" },
                    { value: "done", label: `Done (${doneItems.length})` },
                  ]}
                />
              }
            />
            {query.isError ? (
              <ErrorStrip
                error={query.error}
                retrying={query.isFetching}
                onRetry={() => void query.refetch()}
              />
            ) : null}
            {data &&
            !query.isPlaceholderData &&
            view === "open" &&
            openItems.length > 0 ? (
              <p className="sp-tab-note">
                About {fmtInt(Math.round(potential))} more clicks over{" "}
                {RANGE_LABELS[range].toLowerCase()} if these fixes work. The
                biggest gains are first.
                {data.hasMore ? " Showing the top 100 pages." : ""}
              </p>
            ) : null}
            {query.isPending ? (
              <DataGrid
                label="Fix queue"
                columns={gridColumns}
                rows={[]}
                getRowId={(row) => row.page}
                loading={6}
              />
            ) : !data ? null : shown.length === 0 ? (
              view === "open" ? (
                <SectionMessage
                  icon={CheckCircleIcon}
                  tone="ok"
                  title="Nothing to fix in these dates"
                  divider
                >
                  No page has a low click rate for its position, sits in
                  positions 5 to 20, or lost traffic against the period before.
                </SectionMessage>
              ) : (
                <SectionMessage
                  icon={ListChecksIcon}
                  title="No pages marked done"
                  divider
                >
                  Mark a page done once you've fixed it, and it moves here.
                </SectionMessage>
              )
            ) : (
              <DataGrid
                label="Fix queue"
                columns={gridColumns}
                rows={shown}
                getRowId={(row) => row.page}
                sort={sort}
                onSort={(field) =>
                  setSort((current) => nextSort(current, field))
                }
                actionsWidth="96px"
                actionsVisible
                rowActions={(row) =>
                  view === "open" ? (
                    <button
                      type="button"
                      className="o-btn o-btn-secondary o-sm"
                      onClick={() => markDone(row.page)}
                    >
                      Mark done
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="o-btn o-btn-quiet o-sm"
                      onClick={() => reopen(row.page)}
                    >
                      Reopen
                    </button>
                  )
                }
              />
            )}
          </Panel>
        )}
      </PageFrame>
    </div>
  );
}
