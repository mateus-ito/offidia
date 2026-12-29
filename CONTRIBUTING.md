# Contributing to Offidia

## AI providers

Offidia does not add built-in entries, presets or links for services that offer an OpenAI-compatible Chat Completions API.
Users can already connect them in Settings › **AI** › **Add provider** with a name, a server address and a key; see
[Use another OpenAI-compatible service](README.md#use-another-openai-compatible-service). Pull requests that add such a
service by name will be closed with a pointer to this page, whoever sends them.

If you run a service and want it to work well in Offidia:

- Allow browser calls (CORS) to `/models` and `/chat/completions`, with the `authorization` and `content-type` headers,
  also from the origin `null` (Offidia is often opened as a file).
- Return the model list from `GET /models` as `{ "data": [{ "id": "…" }] }`.
- Describe each model with `supported_parameters` (include `tools` if it takes tools) and
  `architecture.input_modalities` / `output_modalities`. Offidia reads these to show what a model can do.
- Put the setup steps for Offidia in your own documentation.

If a compatible service does not work, please open an issue or a pull request that fixes the general code path rather than
one for that service alone.

A new built-in provider is considered only when it needs a different API format that the generic path cannot cover, as with
Anthropic's Messages API or an OpenCode server. Please open an issue first. OpenRouter stays built in because it shipped
before this rule.

## Code

- Edit `src/`, not `offidia.html`, which `node tools/build.mjs` generates. The comment at the top of `tools/build.mjs`
  explains the layout.
- Run `node tools/i18n.mjs --check` after changing text on screen, and the related tests with `node tools/test.mjs <name>`.
  The comment at the top of `tools/test.mjs` explains the setup.
