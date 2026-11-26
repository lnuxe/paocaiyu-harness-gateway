# Harness reference

One row per harness, grouped by the three surfaces every harness resolves.

| Harness | Tier | endpoint | credentials | model list |
|---|---|---|---|---|
| Claude Code | stable | `ANTHROPIC_BASE_URL` | `ANTHROPIC_AUTH_TOKEN` | `ANTHROPIC_MODEL` + `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU}_MODEL` |
| Codex | stable | `[model_providers.X].base_url` | `[model_providers.X.http_headers]` | `model_catalog_json` |
| DSH | stable | provider `baseURL` | provider `apiKeyEnv` | provider `models[]` |
| Antigravity | experimental | `AGY_LLM_GATEWAY_URL` | `AGY_LLM_GATEWAY_API_KEY` | `AGY_LLM_GATEWAY_MODELS` |
| Cursor | experimental | `CURSOR_LOCAL_AGENT_BASE_URL` | `CURSOR_LOCAL_AGENT_API_KEY` | bundle flag; models come from the gateway |

## Protocol requirements

| Harness | Wire protocol | Notes |
|---|---|---|
| Claude Code | Anthropic Messages | needs `/v1/messages`; OpenAI-only gateways require a translation route |
| Codex | OpenAI Responses or Chat Completions | choose with `wire_api` |
| DSH | OpenAI Chat Completions or Anthropic Messages | choose with `api` |
| Antigravity | OpenAI Chat Completions or a Gemini-native protocol | choose with `AGY_LLM_GATEWAY_WIRE_PROTOCOL` |
| Cursor | OpenAI Chat Completions | endpoint is compiled in; the flag patch makes it read the environment |

## Common failure modes

| Symptom | Cause |
|---|---|
| Picker stays empty | model list came from the vendor, not from local config |
| Model listed but 404 on use | listed by the gateway but retired upstream, or slug mismatch |
| Everything works, output truncated | harness caps output for unrecognised model families |
| Config ignored after edit | harness only reads config at process start; fully quit first |
| 401 | key read from a variable not exported in the shell that launched the harness |
| 400 on every request | protocol mismatch (Anthropic endpoint hit with OpenAI body, or the reverse) |
| Cursor: patch stopped working | the client upgraded and replaced the bundle; re-run `cursor-localmode check || cursor-localmode apply` |
| Cursor: patch applied but no traffic | the environment was missing at launch; the app does not read the shell rc |

## Counting what actually landed

A harness that silently drops entries is the normal case, not the exception. Count from the harness side,
not from your config file:

| harness | how to count |
|---|---|
| any | `pcg list --base URL --json | jq length` — what the gateway offers |
| Antigravity | picker length, or the CLI model list piped to `wc -l`; also grep the language server log for a placeholder-limit warning |
| Codex | the catalog json length; unknown slugs only fail at request time |
| DSH / Claude Code | the provider model array / the environment variable you set |
| Cursor | nothing to count — the picker follows the gateway |

If the gateway offers more than the harness shows, the difference is a cap, not a bug. Find the cap in
that harness log before trimming the list by guesswork.

## Checking a model list before writing config

```bash
pcg list  --base "$GATEWAY_BASE" --json > models.json
pcg probe --base "$GATEWAY_BASE" --all --conc 3
```

Prefer `--conc 2` or `3`. High concurrency makes upstreams queue, and the timeouts look like dead
models. Re-probe any failure serially before dropping it.
