import { Btn } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";

export function Failed({
  error,
  pending,
  onRetry,
}: {
  error: unknown;
  pending: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="cp-section" role="alert">
      <p>{getStandardErrorMessage(error, "Couldn't load this.")}</p>
      <Btn size="sm" pending={pending} onClick={onRetry}>
        Try again
      </Btn>
    </div>
  );
}
