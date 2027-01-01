import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Btn } from "@/client/components/optic";
import { Loading, type useAction } from "./useAction";
import { LINK_RE } from "./schema";
import {
  getActionForm,
  planPipelineRewrite,
  writePipelinePost,
} from "./serverFunctions";

// The brief's few typed fields. What the server knows isn't asked.

const number = (value: string) => (value === "" ? undefined : Number(value));

export function BriefForm({
  projectId,
  target,
  action,
}: {
  projectId: string;
  /** An idea, or a live post to rewrite. */
  target: { keyword: string } | { ref: number | string };
  action: ReturnType<typeof useAction>;
}) {
  const query = useQuery({
    queryKey: ["contentPipelineForm", projectId, target],
    queryFn: () => getActionForm({ data: { projectId, target } }),
    gcTime: 0,
  });
  const [typed, setTyped] = useState({
    keyword: "",
    volume: "",
    difficulty: "",
    reason: "",
    links: "",
  });
  const known = query.data;
  if (!known) return <Loading query={query} label="Loading the form" />;
  if (!known.ok) return <p className="cp-warn">{known.message}</p>;

  const rewrite = "ref" in target;
  const linkTo = typed.links.split(/[\s,]+/).filter(Boolean);
  const badLinks = linkTo.length > 5 || !linkTo.every((p) => LINK_RE.test(p));
  const field = (name: keyof typeof typed) => ({
    value: typed[name],
    onChange: (event: { target: { value: string } }) =>
      setTyped({ ...typed, [name]: event.target.value }),
  });
  const submit = () => {
    const shared = {
      projectId,
      linkTo,
      volume: number(typed.volume),
      difficulty: number(typed.difficulty),
    };
    action.run(() =>
      "keyword" in target
        ? writePipelinePost({ data: { ...shared, keyword: target.keyword } })
        : planPipelineRewrite({
            data: {
              ...shared,
              ref: target.ref,
              reason: typed.reason,
              keyword: typed.keyword || undefined,
            },
          }),
    );
  };

  return (
    <form
      className="cp-form"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {rewrite ? (
        <label>
          Why rewrite it
          <input
            className="o-input"
            maxLength={500}
            required
            {...field("reason")}
          />
        </label>
      ) : null}
      {known.keyword === null ? (
        <label>
          Keyword
          <input
            className="o-input"
            maxLength={120}
            required
            {...field("keyword")}
          />
        </label>
      ) : null}
      {known.volume === null ? (
        <label>
          Searches a month
          <input
            className="o-input"
            type="number"
            min={0}
            max={100_000_000}
            step={1}
            required
            {...field("volume")}
          />
        </label>
      ) : null}
      {known.difficulty === null ? (
        <label>
          Keyword difficulty, 0 to 100
          <input
            className="o-input"
            type="number"
            min={0}
            max={100}
            step="any"
            required
            {...field("difficulty")}
          />
        </label>
      ) : null}
      <label>
        Pages to link to (optional, up to 5)
        <textarea
          rows={2}
          placeholder="/blog/a-post/"
          aria-invalid={badLinks || undefined}
          {...field("links")}
        />
      </label>
      {badLinks ? (
        <p className="cp-bad">
          Use up to 5 paths on replynodes.com, such as /blog/a-post/
        </p>
      ) : null}
      <Btn
        type="submit"
        variant="primary"
        pending={action.pending}
        disabled={badLinks}
      >
        {rewrite ? "Queue the rewrite" : "Write post"}
      </Btn>
    </form>
  );
}
