// DSH: a profile patch overlay adds providers to the pi-ai LLM plugin.

export const meta = { id: "dsh", tier: "stable", label: "DSH" , validated: { version: "0.2.1-alpha.2", date: "2026-11" } };

export async function plan({ base, keyEnv, models }) {
  const provider = "paocaiyu";
  const lines = [
    "# ~/.dsh/profiles/<profile>/cordis.patch.yml",
    "- id: llm-pi-ai",
    '  name: "@deepseek-ai/dsh-llm-pi-ai"',
    "  config:",
    "    providers:",
    "      " + provider + ":",
    "        apiKeyEnv: " + keyEnv,
    "        api: openai-completions",
    '        baseURL: "' + base + '"',
    "        compat:",
    "          supportsDeveloperRole: false",
    "          maxTokensField: max_tokens",
    "        models:",
  ];
  for (const id of models) {
    lines.push("          - id: " + id);
    lines.push("            input: [text]");
  }

  return {
    warnings: [
      "apiKeyEnv names the environment variable, not the key itself. Export " + keyEnv + " in the shell that starts dsh.",
      "If your gateway accepts the developer role, drop compat.supportsDeveloperRole: false.",
    ],
    snippets: [
      { title: "cordis.patch.yml", path: "~/.dsh/profiles/<profile>/cordis.patch.yml", body: lines.join("\n") },
      { title: "verify", body: 'pnpm dsh --profile <profile> "run: echo DSH_OK"' },
    ],
    files: [{ path: "~/.config/paocaiyu-harness-gateway/dsh.patch.yml", content: lines.join("\n") + "\n" }],
  };
}
