import { useQuery } from "@tanstack/react-query";
import { fmtDecimal, fmtInt, SkeletonRows } from "@/client/components/optic";
import { Failed } from "./Failed";
import { shortDate } from "./labels";
import type { PageStats, PipelinePerformance } from "./schema";
import { getPipelinePerformance } from "./serverFunctions";

function change(current: number, previous: number): string {
  const diff = current - previous;
  if (diff === 0) return "no change";
  return `${diff > 0 ? "+" : "−"}${fmtInt(Math.abs(diff))}`;
}

function positionChange(current: PageStats, previous: PageStats): string {
  if (current.position === null || previous.position === null) return "–";
  const diff = previous.position - current.position;
  if (Math.abs(diff) < 0.05) return "no change";
  return `${diff > 0 ? "up" : "down"} ${fmtDecimal(Math.abs(diff))}`;
}

const NO_NUMBERS: Record<
  Exclude<PipelinePerformance["status"], "ok">,
  string
> = {
  not_live: "This post isn't live yet.",
  not_connected: "Connect Search Console to see this post's numbers.",
  error: "Search Console didn't answer. Try again later.",
};

export function Performance({
  projectId,
  selected,
}: {
  projectId: string;
  /** An issue number or a slug. */
  selected: number | string;
}) {
  const query = useQuery({
    queryKey: ["contentPipelinePerformance", projectId, selected],
    queryFn: () =>
      getPipelinePerformance({ data: { projectId, ref: selected } }),
    staleTime: 60_000,
  });
  if (query.isPending) return <SkeletonRows label="Loading the numbers" />;
  if (query.isError) {
    return (
      <Failed
        error={query.error}
        pending={query.isFetching}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const data = query.data;
  if (data.status !== "ok") {
    return <p className="cp-sub">{NO_NUMBERS[data.status]}</p>;
  }
  const { current, previous, daily, queries } = data;
  const most = Math.max(1, ...daily.map((day) => day.views));
  return (
    <>
      <section className="cp-section">
        <h3>Last 28 days, against the 28 before</h3>
        <dl className="cp-stats cp-stats-big">
          <div>
            <dt>Views</dt>
            <dd>{fmtInt(current.views)}</dd>
            <dd className="cp-sub">{change(current.views, previous.views)}</dd>
          </div>
          <div>
            <dt>Clicks</dt>
            <dd>{fmtInt(current.clicks)}</dd>
            <dd className="cp-sub">
              {change(current.clicks, previous.clicks)}
            </dd>
          </div>
          <div>
            <dt>Position</dt>
            <dd>
              {current.position === null ? "–" : fmtDecimal(current.position)}
            </dd>
            <dd className="cp-sub">{positionChange(current, previous)}</dd>
          </div>
        </dl>
      </section>
      <section className="cp-section">
        <h3>Views per day</h3>
        {daily.length === 0 ? (
          <p className="cp-sub">No views in these days.</p>
        ) : (
          <div
            className="cp-bars"
            role="img"
            aria-label={`Views per day, ${daily.length} days, most ${most}`}
          >
            {daily.map((day) => (
              <span
                key={day.date}
                style={{ height: `${(day.views / most) * 100}%` }}
                title={`${shortDate(day.date)}: ${fmtInt(day.views)}`}
              />
            ))}
          </div>
        )}
      </section>
      <section className="cp-section">
        <h3>Top search terms</h3>
        {queries.length === 0 ? (
          <p className="cp-sub">Google reports no search terms.</p>
        ) : (
          <table className="cp-terms">
            <thead>
              <tr>
                <th>Term</th>
                <th>Views</th>
                <th>Clicks</th>
                <th>Pos.</th>
              </tr>
            </thead>
            <tbody>
              {queries.map((row) => (
                <tr key={row.query}>
                  <td>{row.query}</td>
                  <td>{fmtInt(row.views)}</td>
                  <td>{fmtInt(row.clicks)}</td>
                  <td>{fmtDecimal(row.position)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
