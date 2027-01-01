// Settings our code reads, merged into the app's env types.
declare namespace Cloudflare {
  interface Env {
    // Runs five web research tools on ReplyNodes (self-hosted only).
    REPLYNODES_API_KEY?: string;
    REPLYNODES_API_URL?: string;
    // The Content Pipeline board (self-hosted only): the "owner/name" of the
    // repository with the post issues, a read token for it, and the draft
    // limit (default 5).
    BOARD_GITHUB_REPO?: string;
    BOARD_GITHUB_TOKEN?: string;
    BOARD_MAX_DRAFTS?: string;
    // Set to "openrouter" to collect AI Visibility answers for ChatGPT, Gemini,
    // Claude and Perplexity through OPENROUTER_API_KEY instead of DataForSEO.
    AI_TRACKING_PROVIDER?: string;
    // Optional model slug per engine for that mode (see openrouter/tracking.ts).
    OPENROUTER_TRACKING_MODEL_CHATGPT?: string;
    OPENROUTER_TRACKING_MODEL_GEMINI?: string;
    OPENROUTER_TRACKING_MODEL_CLAUDE?: string;
    OPENROUTER_TRACKING_MODEL_PERPLEXITY?: string;
  }
}
