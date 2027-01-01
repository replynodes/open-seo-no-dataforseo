import { useState } from "react";
import { Btn } from "@/client/components/optic";
import { ApproveBox } from "./ApproveBox";
import { BriefForm } from "./BriefForm";
import { ResultLine, useAction } from "./useAction";
import type { Column, PostState } from "./schema";
import { askPipelineChanges, checkPipelinePost } from "./serverFunctions";

// The buttons of the side panel.

export type Gate = {
  /** False hides every button: the token can't write. */
  canWrite: boolean;
  /** Why no new post or rewrite can start. */
  atLimit: string | null;
};

/** "Approve keyword", then the brief's form and "Write post". */
export function IdeaActions({
  projectId,
  keyword,
  gate,
}: {
  projectId: string;
  keyword: string;
  gate: Gate;
}) {
  const [approved, setApproved] = useState(false);
  const action = useAction(projectId);
  if (!gate.canWrite) return null;
  return (
    <section className="cp-section">
      <h3>Write this post</h3>
      {gate.atLimit ? (
        <p className="cp-warn">{gate.atLimit}</p>
      ) : !approved ? (
        <Btn variant="primary" onClick={() => setApproved(true)}>
          Approve keyword
        </Btn>
      ) : (
        <BriefForm projectId={projectId} target={{ keyword }} action={action} />
      )}
      <ResultLine result={action.result} />
    </section>
  );
}

/** What can be done with a post, by where it is. */
export function PostActions({
  projectId,
  selected,
  column,
  state,
  isOpen,
  problem,
  small,
  live,
  gate,
}: {
  projectId: string;
  /** An issue number or a slug. */
  selected: number | string;
  column: Column | null;
  state: PostState | null;
  isOpen: boolean;
  problem: boolean;
  /** A small fix or an owner edit: the watcher takes no change requests. */
  small: boolean;
  live: boolean;
  gate: Gate;
}) {
  const action = useAction(projectId);
  const [planning, setPlanning] = useState(false);
  const issueNumber = typeof selected === "number" ? selected : null;
  const waiting = issueNumber !== null && isOpen && column === "approval";
  const recheck = issueNumber !== null && !isOpen && problem;
  const rewrite = column === "watching" && live;
  if (!gate.canWrite) return null;
  if (!waiting && !recheck && !rewrite && !action.result) return null;
  return (
    <section className="cp-section">
      <h3>Actions</h3>
      {waiting && state === "ready" ? (
        <>
          <ApproveBox
            projectId={projectId}
            issueNumber={issueNumber}
            action={action}
          />
          {small ? null : (
            <ChangesBox
              projectId={projectId}
              issueNumber={issueNumber}
              action={action}
            />
          )}
        </>
      ) : null}
      {recheck ? (
        <Btn
          pending={action.pending}
          onClick={() =>
            action.run(() =>
              checkPipelinePost({ data: { projectId, issueNumber } }),
            )
          }
        >
          Check again
        </Btn>
      ) : null}
      {!rewrite ? null : gate.atLimit ? (
        <p className="cp-warn">{gate.atLimit}</p>
      ) : !planning ? (
        <Btn onClick={() => setPlanning(true)}>Plan a rewrite</Btn>
      ) : (
        <BriefForm
          projectId={projectId}
          target={{ ref: selected }}
          action={action}
        />
      )}
      <ResultLine result={action.result} />
    </section>
  );
}

function ChangesBox({
  projectId,
  issueNumber,
  action,
}: {
  projectId: string;
  issueNumber: number;
  action: ReturnType<typeof useAction>;
}) {
  const [note, setNote] = useState("");
  return (
    <form
      className="cp-form"
      onSubmit={(event) => {
        event.preventDefault();
        action.run(() =>
          askPipelineChanges({ data: { projectId, issueNumber, note } }),
        );
      }}
    >
      <label>
        What should change
        <textarea
          rows={3}
          maxLength={2000}
          required
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <Btn type="submit" pending={action.pending} disabled={!note.trim()}>
        Ask for changes
      </Btn>
    </form>
  );
}
