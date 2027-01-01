import type { OpenRouterAnswer } from "./tracking";
import {
  parseLlmResponseAnswer,
  type ParsedAiAnswer,
} from "@/server/features/ai-visibility/providers/aiEvidence";

/**
 * Normalize one OpenRouter answer into the shape every provider saves, through
 * the parser for DataForSEO's model answers. Links the model wrote into its
 * text count as cited too.
 */
export function parseOpenRouterAnswer(
  answer: OpenRouterAnswer,
): ParsedAiAnswer {
  return parseLlmResponseAnswer({
    items: [
      {
        type: "message",
        sections: [
          {
            text: answer.markdown,
            annotations: [...answer.sources, ...linkedPages(answer.markdown)],
          },
        ],
      },
    ],
  });
}

/** Pages the answer links to in its text, leaving out images. */
function linkedPages(markdown: string): { url: string }[] {
  return Array.from(
    markdown.matchAll(
      /(?<!!)\[(?:[^[\]]|\[[^\]]*\])*\]\((https?:\/\/[^)\s]+)\)/g,
    ),
    ([, url]) => ({ url }),
  );
}
