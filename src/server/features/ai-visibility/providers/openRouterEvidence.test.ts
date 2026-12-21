import { describe, expect, it } from "vitest";
import { parseOpenRouterAnswer } from "./openRouterEvidence";

describe("parseOpenRouterAnswer", () => {
  it("keeps the answer and de-duplicates annotation and linked citations", () => {
    const answer = parseOpenRouterAnswer({
      markdown:
        "Try [Acme](https://acme.com/docs?utm_source=x) for company data.",
      sources: [
        { url: "https://acme.com/docs", title: "Acme docs" },
        { url: "https://other.com/page", title: null },
      ],
    });
    expect(answer.answerText).toBe("Try Acme for company data.");
    expect(answer.citations.map((citation) => citation.url)).toEqual([
      "https://acme.com/docs",
      "https://other.com/page",
    ]);
  });

  it("returns no answer for empty content", () => {
    const answer = parseOpenRouterAnswer({ markdown: "", sources: [] });
    expect(answer.answerMarkdown).toBeNull();
  });
});
