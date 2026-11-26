// Codex: ~/.codex/config.toml provider block + a model catalog so the picker lists your models.

export const meta = { id: "codex", tier: "stable", label: "Codex" , validated: { version: "0.167.1", date: "2026-11" } };

const catalogEntry = (id, priority) => ({
  slug: id,
  display_name: id,
  description: "served by the configured gateway",
  context_window: 131072,
  max_context_window: 131072,
  auto_compact_token_limit: 100000,
  default_verbosity: "low",
  support_verbosity: true,
  apply_patch_tool_type: "freeform",
  web_search_tool_type: "text",
  input_modalities: ["text"],
  supports_parallel_tool_calls: true,
  truncation_policy: { mode: "tokens", limit: 10000 },
  supported_reasoning_levels: ["low", "medium", "high"],
  default_reasoning_level: "high",
  shell_type: "default",
  visibility: "list",
  supported_in_api: true,
  priority,
});

export async function plan({ base, keyEnv, models }) {
  const provider = "paocaiyu";
  const toml = [
    "# ~/.codex/config.toml",
    'model = "' + models[0] + '"',
    'model_provider = "' + provider + '"',
    'model_catalog_json = "~/.codex/paocaiyu-catalog.json"',
    'model_reasoning_effort = "high"',
    "",
    "[model_providers." + provider + "]",
    'name = "paocaiyu harness gateway"',
    'base_url = "' + base + '"',
    'wire_api = "completions"',
    "requires_openai_auth = false",
    "# env_key names a variable; Codex reads the key at request time and never stores it here.",
    'env_key = "' + keyEnv + '"',
  ].join("\n");

  const catalog = { models: models.map((id, i) => catalogEntry(id, models.length - i)) };

  return {
    warnings: [
      'wire_api = "completions" targets OpenAI chat completions. If your gateway implements the Responses API, switch it to "responses".',
      'the key is referenced through env_key, never written into config.toml; export ' + keyEnv + ' in the shell that launches codex.',
    ],
    snippets: [
      { title: "config.toml", path: "~/.codex/config.toml", body: toml },
      {
        title: "model catalog (generated)",
        path: "~/.codex/paocaiyu-catalog.json",
        body: JSON.stringify(catalog, null, 2).slice(0, 700) + "\n  ...",
      },
      { title: "verify", body: 'codex exec "run: echo CODEX_OK"' },
    ],
    files: [
      { path: "~/.codex/paocaiyu-catalog.json", content: JSON.stringify(catalog, null, 2) + "\n" },
      { path: "~/.codex/paocaiyu-provider.toml", content: toml + "\n" },
    ],
  };
}
