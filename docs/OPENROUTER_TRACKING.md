# AI Visibility through OpenRouter (no DataForSEO)

By default OpenSEO collects AI Visibility answers through DataForSEO. If you only want Prompt Tracking and do not want to top up DataForSEO, collect the answers through [OpenRouter](https://openrouter.ai) instead.

## Turn it on

Set both values wherever you set `DATAFORSEO_API_KEY`:

```
OPENROUTER_API_KEY=sk-or-...
AI_TRACKING_PROVIDER=openrouter
```

Restart OpenSEO, open **Prompt Tracking → Tracking settings** and pick engines. ChatGPT, Gemini, Claude and Perplexity are asked through OpenRouter with web search. Each answer's text and cited pages feed the same mention, citation and share-of-voice numbers as before.

## What it does and does not cover

- **Covered:** ChatGPT, Gemini, Claude and Perplexity prompt tracking, manual and scheduled.
- **Not covered:** Google AI Overviews and AI Mode have no model to ask, so they still need DataForSEO. Keyword research, backlinks, domain overview, rank tracking and Prompt Explorer also still use DataForSEO.
- **Prompt Research** still asks ChatGPT through DataForSEO or Cloro.
- **Self-hosted only.** The mode is ignored on hosted and Every App deployments.
- **Answers differ from the consumer apps.** These are model API answers with web search, not what the ChatGPT or Gemini app shows. Use them to track your trend over time.
- **Billing.** OpenRouter bills you at its model prices. The cost estimate in the app still shows DataForSEO prices and says so.

## Choosing models

Each engine has a cheap default. Override one with `OPENROUTER_TRACKING_MODEL_CHATGPT`, `_GEMINI`, `_CLAUDE` or `_PERPLEXITY`, set to an [OpenRouter model id](https://openrouter.ai/models). Models other than Perplexity's and `-search-preview` models get OpenRouter's web search plugin added.
