import {
  askOpenRouter,
  type OpenRouterAnswer,
  type OpenRouterTrackingEngine,
} from "@/server/lib/openrouter-tracking";
import {
  citationsFrom,
  markdownToText,
  withoutNul,
  type ParsedAiAnswer,
} from "./dataforseoEvidence";

/** Asks one prompt through OpenRouter and normalizes the answer. */
export async function collectOpenRouterAnswer(
  engine: OpenRouterTrackingEngine,
  prompt: string,
  maxOutputTokens: number,
): Promise<ParsedAiAnswer> {
  return parseOpenRouterAnswer(
    await askOpenRouter(engine, prompt, maxOutputTokens),
  );
}

/**
 * Normalize one OpenRouter answer into the shape every provider saves. Cited
 * pages go through the same URL cleanup as DataForSEO's, and links the model
 * wrote into its text count as cited too.
 */
export function parseOpenRouterAnswer(
  answer: OpenRouterAnswer,
): ParsedAiAnswer {
  const markdown = withoutNul(answer.markdown);
  const answerText = markdownToText(markdown);
  return {
    answerMarkdown: answerText.trim() ? markdown : null,
    answerText: answerText.trim() ? answerText : "",
    citations: citationsFrom([...answer.sources, ...linkedPages(markdown)]),
    collectedAt: null,
  };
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
