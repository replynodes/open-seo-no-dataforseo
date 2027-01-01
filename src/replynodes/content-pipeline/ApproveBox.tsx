import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Btn } from "@/client/components/optic";
import { Loading, type useAction } from "./useAction";
import { approvePipelinePost, getPipelineApproval } from "./serverFunctions";

// "Approve and schedule". The diff comes first; the merge is the second press.

export function ApproveBox({
  projectId,
  issueNumber,
  action,
}: {
  projectId: string;
  issueNumber: number;
  action: ReturnType<typeof useAction>;
}) {
  const [looking, setLooking] = useState(false);
  const [picked, setPicked] = useState<string>();
  const query = useQuery({
    queryKey: ["contentPipelineApproval", projectId, issueNumber],
    queryFn: () => getPipelineApproval({ data: { projectId, issueNumber } }),
    enabled: looking,
    gcTime: 0,
  });

  if (!looking) {
    return (
      <Btn variant="primary" onClick={() => setLooking(true)}>
        Review the changes
      </Btn>
    );
  }
  const shown = query.data;
  if (!shown) return <Loading query={query} label="Loading the changes" />;
  if (!shown.ok) return <p className="cp-warn">{shown.message}</p>;
  const date = picked ?? shown.date;

  return (
    <form
      className="cp-form"
      onSubmit={(event) => {
        event.preventDefault();
        action.run(() =>
          approvePipelinePost({
            data: {
              projectId,
              issueNumber,
              seenHead: shown.head,
              date: shown.isNew ? date : undefined,
            },
          }),
        );
      }}
    >
      {shown.files.map((file) => (
        <details key={file.path} className="cp-diff" open>
          <summary>
            {file.path} <span className="cp-sub">{file.status}</span>
          </summary>
          {file.patch === null ? (
            <p className="cp-warn">Not shown: open the pull request.</p>
          ) : (
            <pre>{file.patch}</pre>
          )}
        </details>
      ))}
      {shown.isNew ? (
        <label>
          Publish date
          <input
            className="o-input"
            type="date"
            required
            min={shown.today}
            value={date}
            onChange={(event) => setPicked(event.target.value)}
          />
        </label>
      ) : (
        <p className="cp-sub">
          The publish date stays. lastModified becomes {shown.today}.
        </p>
      )}
      <Btn type="submit" variant="primary" pending={action.pending}>
        Approve and schedule
      </Btn>
      <p className="cp-sub">This merges the pull request into main.</p>
    </form>
  );
}
