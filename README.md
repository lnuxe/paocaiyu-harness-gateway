**English** | [简体中文](README.zh-CN.md)

# paocaiyu-harness-gateway

**Plug any OpenAI-compatible endpoint into the model picker of the agent harness you already use.**

Agent harnesses ship with a curated list of models that only their own backend can serve. If you run
your own gateway — LiteLLM, one-api, vLLM, Ollama, a corporate proxy — those models are invisible to
the picker, and the harness keeps asking you to sign in to a vendor account you may not even have.

This tool reads your gateway's model list once and renders the configuration each harness needs, in
the form that harness actually honours. Nothing is written unless you pass `--write`.

```bash
# 4000 is LiteLLM default; use whatever port your gateway listens on
npx paocaiyu-harness-gateway list  --base http://127.0.0.1:4000/v1
npx paocaiyu-harness-gateway probe --base http://127.0.0.1:4000/v1 --top 20
npx paocaiyu-harness-gateway inject codex --base http://127.0.0.1:4000/v1
```

## Intended use

Point a harness at a gateway you operate, or one you are authorised to use, on a machine you control.
The project configures clients; it does not provide, proxy, or share access to any model service. Two
targets touch vendor-owned configuration — Antigravity uses an enterprise setting the product already
exposes, and Cursor is patched on your own copy — and both are labelled experimental for that reason.

## Support matrix

| Harness | Tier | Validated on | Mechanism |
|---|---|---|---|
| **Claude Code** | stable | 2.1.71 | environment variables (`ANTHROPIC_BASE_URL` et al.) |
| **Codex** | stable | 0.167.1 | `config.toml` provider block + model catalog json |
| **DSH** | stable | 0.2.1-alpha.2 | profile patch overlay (`cordis.patch.yml` providers) |
| **Antigravity** | experimental | 2.35.2 | `AGY_LLM_GATEWAY_*` environment surface, undocumented |
| **Cursor** | experimental | 3.31.15 | bundle patch (`localMode`) plus re-signing |

"Stable" means the mechanism is a documented configuration option of the harness. "Experimental"
means it works today against the release in the table and may disappear in the next one. The version
column is the build each target was last verified on — see [Version drift](#version-drift).

## The three injection surfaces

Every harness resolves the same three things. Once you know where each one comes from, the harness is
configurable — and the third one is the lever that matters:

| Surface | Question | Typical carrier |
|---|---|---|
| endpoint | where do requests go? | env var, config base_url, hardcoded constant |
| credentials | what identity is used? | env var, config header, keychain, OAuth |
| **model list** | what can the picker show? | server endpoint, local catalog file, compiled enum |

**When the model list can be supplied locally, the harness stops validating entitlement with the
vendor** — credentials degrade to a placeholder and the vendor origin never gets contacted for model
resolution. That is why supplying a catalog is more effective than pointing at a different URL: the
URL alone still leaves the harness asking the vendor which models exist.

## Commands

```bash
pcg list    [--base URL] [--json]                  # group /v1/models by family
pcg probe   [--base URL] [--top N] [--conc N]      # send a real request to each model
pcg inject  <target> [--base URL] [--key-env NAME] [--models a,b] [--write]
pcg doctor                                         # what is currently configured
```

`--base` accepts `http://host:port` or `http://host:port/v1`; `GATEWAY_BASE` and `GATEWAY_KEY` are
read from the environment when flags are absent.

`probe` matters more than it looks. Gateways routinely list models that are retired, mispriced, or
routed to an upstream that rejects them. A catalog built from `/v1/models` alone will contain dead
entries that fail at request time, and several harnesses truncate or reject the whole list when one
entry is bad. `probe` sends a real chat completion to each candidate and reports status and latency.

`inject` is a dry run by default: it prints the exact snippet and target path. `--write` persists it
and keeps a `.bak` of whatever was there before.

## Per-harness notes

### Claude Code

Environment variables, nothing else:

```bash
export ANTHROPIC_BASE_URL="http://127.0.0.1:4000"
export ANTHROPIC_AUTH_TOKEN="$GATEWAY_KEY"
export ANTHROPIC_MODEL="my-model"
export ANTHROPIC_DEFAULT_OPUS_MODEL="my-model"
export ANTHROPIC_DEFAULT_SONNET_MODEL="my-model"
export ANTHROPIC_DEFAULT_HAIKU_MODEL="my-fast-model"
```

Claude Code speaks the Anthropic protocol. An OpenAI-compatible gateway needs an Anthropic route
(`/v1/messages`) in front of it — LiteLLM exposes one, and `inject claude-code` probes for it and
warns when it is missing. Set the haiku tier to a small model: it drives title generation and command
suggestions, which fire far more often than your main model.

### Codex

`inject codex` renders a provider block plus a catalog:

```toml
model = "my-model"
model_provider = "paocaiyu"
model_catalog_json = "~/.codex/paocaiyu-catalog.json"

[model_providers.paocaiyu]
base_url = "http://127.0.0.1:4000/v1"
wire_api = "completions"
requires_openai_auth = false
env_key = "GATEWAY_KEY"   # names a variable; the key never lands in this file
```

`requires_openai_auth = false` is what keeps Codex from demanding a vendor account. The catalog json
is what fills the picker — a provider block alone only makes one model usable, without surfacing it.
`slug` must equal the gateway's model id exactly; a typo shows up as a 404 at request time, not as a
config error.

Use `wire_api = "responses"` only if your gateway implements the Responses API; most OpenAI-compatible
gateways expose chat completions.

### DSH

A profile patch overlay, so the plugin config is extended rather than replaced:

```yaml
- id: llm-pi-ai
  name: "@deepseek-ai/dsh-llm-pi-ai"
  config:
    providers:
      mygateway:
        apiKeyEnv: GATEWAY_KEY
        api: openai-completions
        baseURL: "http://127.0.0.1:4000/v1"
        compat:
          supportsDeveloperRole: false
          maxTokensField: max_tokens
        models:
          - id: my-model
            input: [text]
```

`apiKeyEnv` names a variable, never the key itself. `compat` exists because gateways differ on the
developer role and on which token-limit field they accept.

### Antigravity (experimental)

The language server exposes an enterprise gateway configuration surface driven by environment
variables:

```bash
AGY_LLM_GATEWAY_URL="http://127.0.0.1:4000/v1"
AGY_LLM_GATEWAY_API_KEY="$GATEWAY_KEY"
AGY_LLM_GATEWAY_WIRE_PROTOCOL="openai"     # only "openai" or "genai" are accepted
AGY_LLM_GATEWAY_MODELS="model-a,model-b"   # 32 entries maximum
AGY_LLM_GATEWAY_TIER_PRO="model-a"
AGY_LLM_GATEWAY_TIER_FLASH_LITE="model-b"
```

The environment must reach the language server, so launch the app from a script rather than from the
desktop. `inject antigravity` renders that launcher and detects the installed version.

Two behaviours worth knowing:

- **32 models maximum.** A longer `AGY_LLM_GATEWAY_MODELS` is truncated; worse, if the list is *not*
  supplied at all the server falls back to discovering models from `/v1/models`, and a discovery run
  over more than 32 entries is discarded entirely (nothing appears in the picker). Always supply the
  list explicitly.
- **Built-in name collisions.** A model id that matches a built-in family is displayed under the
  built-in label, while the request still carries your id. Confirm by reading the gateway log rather
  than the picker label.

Three entry points share that surface:

| entry | how |
|---|---|
| App | the launcher above; models appear in the picker |
| CLI `agy` | the same environment; model with `--model`, prompt with `-p` |
| Python SDK | no environment at all: `LocalOpenAIAgentConfig(model=..., base_url=...)` |

Two CLI traps worth pre-empting: prompts are read only from `-p`/`--print`, so a bare positional
argument is rejected outright; and in headless mode every tool call needs an explicit permission
flag, otherwise the run dies with "a tool required the command permission that headless mode
cannot prompt for".

One more: `AGY_LLM_GATEWAY_MODELS` takes a plain comma-separated list. JSON is split on its own
commas and turns into broken ids, which look like missing models rather than a format error.

### Cursor (experimental)

Cursor compiles its agent endpoint into the workbench bundle. The build flag `localMode:!1` is set at
compile time; flipping it to `localMode:!0` makes the agent read `CURSOR_LOCAL_AGENT_BASE_URL` instead.
Two consequences follow: `product.json` records a SHA-256 of that bundle, which must be rewritten, and the
app must be re-signed, or it refuses to load.

`inject cursor --write` generates a script that does the whole sequence and can undo it:

```bash
cursor-localmode status    # version, flag, checksum, signature
cursor-localmode apply     # back up, flip the flag, sync the checksum, re-sign ad-hoc
cursor-localmode check     # exit 2 when the patch needs applying
cursor-localmode revert    # restore the backed-up original bundle
```

Then launch it with the environment; the app does not read your shell rc:

```bash
open -a Cursor --env CURSOR_LOCAL_AGENT_BASE_URL="http://127.0.0.1:4000/v1" \
               --env CURSOR_LOCAL_AGENT_API_KEY="$GATEWAY_KEY"
```

Every Cursor upgrade replaces the bundle and invalidates both the patch and the signature. Re-run
`cursor-localmode check || cursor-localmode apply` after each upgrade, and keep the backup directory
(`~/.cursor-localmode`) — it is the only way back to a pristine bundle short of reinstalling.

Two installations side by side (a patched copy and a stock one) work if each gets its own
`CURSOR_APP` and `CURSOR_BACKUP_DIR`; the backup names are fixed, so sharing one directory across two
bundles makes `revert` restore the wrong file.

This is the one target that modifies a vendor binary. The patch is a one-character constant flip that
preserves file size, the script verifies the flag and checksum afterwards and rolls back on any mismatch,
and nothing runs until you invoke it. It is still a mutation of a file the vendor owns, and it is the
first thing to break when the bundle layout changes.


## Verifying a configuration

The picker is not evidence. For each harness, the reliable signal is that model resolution happened
locally and that a request reached your gateway:

| Harness | Local-resolution evidence | Request evidence |
|---|---|---|
| Claude Code | `claude --debug` shows your base url | gateway log shows the session |
| Codex | provider + catalog loaded | gateway log shows the configured UA |
| DSH | provider id appears in session events | gateway log shows the request |
| Antigravity | `Resolving models from Tier 1 (Inline models.list)` in the language server log | gateway log shows `ua=antigravity` |
| Cursor | `cursor-localmode status` reports localMode on and checksum ok | gateway log shows the request |

Then run one real tool call — a model that can answer "hello" but cannot invoke tools is not a working
integration:

```bash
<harness> "run: echo OK"
```

## Version drift

`pcg inject` prints the installed build next to the validated one and warns when they diverge:

```
target: antigravity  [experimental]  1 models  2.35.2  (validated on 2.35.2)
```

Treat that number as a date, not a promise. What actually decides your risk is which surface the
target leans on:

| target | depends on | drift risk | how to tell it moved |
|---|---|---|---|
| Claude Code | documented environment variables | low | `claude --version`; a renamed variable fails loudly on the first request |
| Codex | documented `config.toml` keys | low | unknown keys are rejected; the catalog schema may gain required fields |
| DSH | a plugin config schema | low | the overlay is validated when the profile loads |
| Antigravity | an undocumented env family plus a model enum | high | the language server log stops reporting `Tier 1 (Inline models.list)` |
| Cursor | the byte layout of a shipped bundle | highest | `cursor-localmode status` reports `mixed`, or `check` exits 2 |

Patch releases stay quiet, minor bumps warn, major bumps say to re-run discovery. None of that is
proof — the only real evidence is a request arriving at your gateway.

When a target stops working after an upgrade, do not patch by guesswork. [docs/discovery.md](docs/discovery.md)
orders the available methods from cheapest to most invasive, and the first two rungs — a documented
option, then a strings scan of the binary — settle most of these cases.

## Limits

- Your gateway must be OpenAI-compatible (`/v1/models`, `/v1/chat/completions`). Anthropic-only
  endpoints work for Claude Code but not for the others.
- Every target is tied to a harness release; [Version drift](#version-drift) covers how that is
  detected and what to do when it breaks.
- Output length can be capped by the harness for models it does not recognise (Antigravity caps such
  models at 4096 output tokens). This is a harness-side metadata gap, not a gateway problem.
- Nothing here handles authentication to a vendor. The point is to configure a gateway you already
  operate.

## Compared with similar projects

The local-gateway approach is well established. [magpie](https://github.com/yetone/magpie) (~42k),
[claude-code-router](https://github.com/musistudio/claude-code-router) (~38k) and
[opencodex](https://github.com/lidge-jun/opencodex) (~19k) all sit between your agents and a model
provider, and they cover far more clients than this project does — magpie alone lists eighty-odd.

They solve a different problem well: run one local gateway, route every agent through it, rotate
accounts when a quota runs out. That needs a resident process, and it puts that process in the
request path.

This project takes the other route: read your gateway once, render the configuration each harness
already honours, then get out of the way. No process, no proxy, no extra hop — requests go straight
to the gateway you configured. What you are left with is a file you can read, diff and edit.

Pick magpie or claude-code-router when you want account rotation, protocol translation across many
providers, and a menu-bar switch. Pick this when you already operate a gateway and only want its
models to appear in the picker, with the smallest possible change.

Two targets here overlap with what those projects do — the Antigravity environment surface and the
Cursor bundle flag are not secrets, and magpie implements both. What this project adds is the
failure detail: the 32-model ceiling that discards a longer list entirely, the context-budget
collapse on unfamiliar model families, and the checksum-and-re-sign sequence that decides whether a
Cursor patch survives a restart. Those live in [docs/discovery.md](docs/discovery.md) and
[docs/harnesses.md](docs/harnesses.md) rather than inside the code.

## Chinese operation manual (skill/)

`skill/` carries the same material as an installable agent skill, written in Chinese and going one
level deeper than the English docs: full config samples per harness, restart procedures, the log
keyword that proves model resolution happened locally, and the failure modes that cost the most time
to diagnose.

```bash
cp -r skill ~/.agents/skills/llm-gateway-injection    # or ~/.claude/skills/
```

It is packaged as a skill rather than prose so an agent loads it when you say “把我们的模型接进某个
IDE”. The two halves are independent: the CLI here and the manual there describe the same surfaces,
and either one works on its own.

This README is also available in [简体中文](README.zh-CN.md).

## Development

```bash
git clone https://github.com/lnuxe/paocaiyu-harness-gateway && cd paocaiyu-harness-gateway
node src/cli.js doctor
node src/cli.js inject codex --base http://127.0.0.1:4000/v1
```

Zero runtime dependencies, plain ESM, Node 18+. Each harness is one file under `src/targets/`
exposing `meta` and `plan(ctx)`; see [docs/discovery.md](docs/discovery.md) for how to add one.

## License

MIT
