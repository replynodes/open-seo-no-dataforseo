import { useState } from "react";
import {
  useMutation,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { SkeletonRows } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import type { ActionResult } from "./schema";

// Running a button. Each result is said under it and in a toast: the card may
// move and take the panel with it.

export function useAction(projectId: string) {
  const client = useQueryClient();
  const [result, setResult] = useState<ActionResult | null>(null);
  const mutation = useMutation({
    mutationFn: async (action: () => Promise<ActionResult>) => {
      setResult(null);
      return action();
    },
    onSuccess: (done) => {
      setResult(done);
      if (done.ok) toast.success(done.message);
      // The line under the buttons can be below the fold on a phone.
      else toast.error(done.message);
    },
    onError: (error) =>
      setResult({
        ok: false,
        message: getStandardErrorMessage(
          error,
          "That didn't finish. Check GitHub before trying again.",
        ),
      }),
    // A failure can leave part of the work done, so read again either way.
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({
          queryKey: ["contentPipeline", projectId],
        }),
        client.invalidateQueries({
          queryKey: ["contentPipelinePost", projectId],
        }),
        client.invalidateQueries({
          queryKey: ["contentPipelineApproval", projectId],
        }),
      ]),
  });
  return {
    run: (action: () => Promise<ActionResult>) => mutation.mutate(action),
    pending: mutation.isPending,
    result,
  };
}

export function ResultLine({ result }: { result: ActionResult | null }) {
  return result ? (
    <p role="status" className={result.ok ? "cp-pass" : "cp-bad"}>
      {result.message}
    </p>
  ) : null;
}

/** A server answer that is still loading, or that failed to load. */
export function Loading({
  query,
  label,
}: {
  query: Pick<UseQueryResult, "isPending" | "error">;
  label: string;
}) {
  if (query.isPending) return <SkeletonRows label={label} />;
  return query.error ? (
    <p className="cp-bad">{getStandardErrorMessage(query.error)}</p>
  ) : null;
}
