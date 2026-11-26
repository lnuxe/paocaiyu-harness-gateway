---
name: llm-gateway-injection
description: 把自有 LLM 网关（OpenAI 兼容或 Anthropic 兼容）的模型接入本地各类 agent harness 的模型选择器并端到端跑通——Antigravity（App + CLI）、Claude Code、Codex、Cursor、DSH。当用户提到"把我们的模型接进某个 IDE/CLI"、"模型选择器里加我们的模型"、"不登录官方账号直接用自建网关"、"harness 内置模型 / 自定义 provider"、"这个客户端只认官方模型"时使用。
---

# LLM Gateway 接入：把自有模型接进任意 harness

## 适用范围

配置你自己运营或已获授权使用的网关，作用在你自己的机器上。本手册描述的都是「把客户端指向自有后端」
的配置方法，不涉及获取、分享或代理任何第三方的模型服务。

两家动到了厂商自有的配置面，因此标注为实验性：Antigravity 用的是产品已经暴露的企业设置，
Cursor 改的是你机器上那份副本。两家都带自检和回滚，也都会在升级后失效。

## 核心模型：每个 harness 都只有三个可接入面

任何 agent harness 能跑起来只认三样东西，接入 = 分别配置这三点：

| 面 | 含义 | 常见载体 |
|---|---|---|
| **① Endpoint** | 请求发到哪 | 环境变量、配置里的 base_url、编译进二进制的常量、硬编码域名 |
| **② 凭证** | 用什么身份 | env / config 里的 key、keychain、文件 token、OAuth |
| **③ 模型清单** | 选择器里能选哪些 | 服务端接口、本地 catalog 文件、二进制里的枚举、proto 描述符 |

最省事的接入点永远是 **③ + ①**：一旦模型清单能由本地文件或环境变量供给，模型解析就发生在本地而不是远端，② 退化成占位值。

**判断优先级**：先找「模型清单从哪读」的日志或字符串。清单可由本地供给的 harness，通常也允许任意 base_url —— 这类是「设计上支持自建网关」的，注入属于正常用法。

## 版本漂移：先判风险，再谈适配

注入方法绑定的是**某个具体版本的某个面**，不是「这个 harness」。记录版本号只是诚实，不是保障——真正管用的是三件事：

1. **记录基线**：交付物里写上「在 X.Y.Z 上验过，某年某月」，说明这是快照
2. **前置检测**：让工具自己判断面还在不在，而不是让人肉猜
3. **漂移后按阶梯重新定位**，不要凭印象打补丁

风险按依赖面的性质分档，不是按 harness 名气分：

| harness | 依赖面 | 风险 | 自检 |
|---|---|---|---|
| Claude Code | 官方文档化 env | 低 | 变量名没了第一次请求就失败，报错直白 |
| Codex | 官方 config.toml 字段 | 低 | 未知键会被拒；catalog schema 可能加必填字段 |
| DSH | 自己的插件 schema | 低 | overlay 在加载时校验 |
| Antigravity | 未文档化 env + 模型枚举 | 高 | 日志不再出现 `Tier 1 (Inline models.list)` |
| Cursor | 产物字节布局 | 最高 | flag 状态出现 `mixed`，或 `check` 退出码非 0 |

patch 版本一般不动面（静默），minor 提示，major 直接要求重走发现流程。
任何自动检测都只是便利：唯一可信的证据是请求真的打到了网关。

## 五家对照表（均已实测可用）

| harness | ① Endpoint | ② 凭证 | ③ 模型清单 | 详见 |
|---|---|---|---|---|
| **Antigravity** App + CLI | `AGY_LLM_GATEWAY_URL` | `AGY_LLM_GATEWAY_API_KEY` | `AGY_LLM_GATEWAY_MODELS`（逗号列表，**上限 32**；未知家族要加别名代理） | [antigravity.md](references/antigravity.md) |
| **Claude Code** | `ANTHROPIC_BASE_URL` | `ANTHROPIC_AUTH_TOKEN` | `ANTHROPIC_MODEL` + `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU}_MODEL` | [claude-code.md](references/claude-code.md) |
| **Codex** | `[model_providers.X].base_url` | 同段 `env_key`（变量名，不落盘） | `model_catalog_json` 指向的 JSON | [codex.md](references/codex.md) |
| **Cursor** | `CURSOR_LOCAL_AGENT_BASE_URL` | 网关无鉴权时留空 | localMode 补丁后由网关 `/v1/models` 供给 | [cursor.md](references/cursor.md) |
| **DSH** | `cordis.patch.yml` 里 provider 的 `baseURL` | 同段 `apiKeyEnv` | 同段 `models[]` 数组 | [dsh.md](references/dsh.md) |

## 执行流程

### 1. 确认网关活着

```bash
curl -s -o /dev/null -w '%{http_code}\n' "$GATEWAY_BASE/healthz"
curl -s "$GATEWAY_BASE/v1/models" | head -c 300
```

### 2. 探测模型可用性（不要只看 /v1/models 列表）

列表里有 ≠ 能用：可能是占位、没额度、上游 404。用 [scripts/gateway-probe.mjs](scripts/gateway-probe.mjs) 逐个发真请求：

```bash
node scripts/gateway-probe.mjs "$GATEWAY_BASE" model-a model-b model-c
```

### 3. 按 harness 接入

进对应 references 文档。每份都含：接入点、完整配置样例、重启方式、日志验证关键字。

### 4. 从日志确认「清单来自本地」而不是「来自官方」

这是判断注入成功的唯一硬证据，比 UI 截图可靠：

| harness | 成功标志 |
|---|---|
| Antigravity | `[ModelConfig] Resolving models from Tier 1 (Inline models.list)` |
| Codex | `model_provider` 生效，请求打到自己 base_url |
| Claude Code | `claude --debug` 里 base_url 是自己的 |
| Cursor | 网关日志出现 `ua=cursor` |
| DSH | 会话事件里 provider id 是自己的 |

### 5. 端到端跑一次真实工具调用（多轮，不要只发一句）

只回一句「你好」不算通过，要跑到 harness 自己执行 shell：

```bash
<harness> "用 shell 依次执行 echo step1、echo step2、echo step3 并原样报告"
```

网关日志要同时满足：模型请求 200 + 请求里带工具 schema + `msgs` 递增到 4 以上。只回一句「你好」看不出上下文预算是否正常——那是别名代理要解决的坑，见 [antigravity.md](references/antigravity.md#四已知限制)。

## 新增一个 harness 的逆向顺序

按成本从低到高，命中即停（手法见 [harness-probing.md](references/harness-probing.md)）：

1. `--help` / 文档 / settings.json 有无 provider 配置项
2. `strings` 二进制找 `BASE_URL`、`_ENDPOINT`、`_API_KEY`、`WIRE_PROTOCOL` 一族环境变量
3. 跑起来看日志有没有「Overriding xxx via ENV」这类句子
4. config schema：报错信息常常直接给出字段名（如 `set models.list[].maxOutputTokens for %q`）
5. Electron app：解 asar 找 `dist/lsDefaults.js` 这类硬编码常量文件
6. Go/Rust 二进制：mmap 扫 proto 字段名与 struct tag，读出请求/响应 schema
7. 最后才考虑 MITM（要 CA + 系统信任 + 处理 pinning，成本最高）

## 脱敏规则（写进文档 / 仓库 / 截图前必须执行）

| 原始 | 替换 |
|---|---|
| `sk-xxxx`、Bearer token | `<GATEWAY_KEY>` |
| 公司内网域名 | `<INTERNAL_LLM_ENDPOINT>` |
| 本机绝对路径 `/Users/<name>/...` | `~/...` 或 `<repo>/...` |
| 内网 IP、账号、员工号 | `<HOST>`、`<ACCOUNT>` |
| OAuth client_id / secret | `<CLIENT_ID>`，不要记录 secret |

提交前跑 [scripts/redact.sh](scripts/redact.sh) 扫一遍。

## 常见坑

- **列表有但用不了**：`/v1/models` 常把占位模型也列出来，必须真发请求验证。
- **改了配置不生效**：多数 harness 只在进程启动时读 env，必须完全退出（含托盘 / 后台助手进程）再起。
- **上限截断是静默的**：Antigravity 超过 32 个直接丢弃多出来的，只在日志 W 级提示，UI 完全看不出来。
- **显示名被内置枚举覆盖**：自定义 id 与 harness 内置 id 同名时，UI 显示内置官方名字（如 Gemini 家族），请求仍发往你的网关；核对时看日志里的 model 字段，不看 UI 文案。
- **未识别家族：上下文预算塌陷（最容易被误判成网关故障）**：`deepseek-*`、`glm-*` 这类 id 不在 harness 内置家族表里时，输出被压到 4096 只是表象，更狠的是上下文预算按极小值算，历史一长就报 `no messages fit within the context token budget`，harness 直接终止 agent（Antigravity UI 显示 `Agent terminated due to error`），重试无效。单轮短问答能通过，所以验证必须跑到多轮工具调用。
- **家族识别多为前缀匹配**：给未知 id 加 `gemini-`/`claude-`/`gpt-` 前缀就能拿到正常窗口，真实 id 用 [scripts/agy-alias-proxy.mjs](scripts/agy-alias-proxy.mjs) 在转发时还原。
- **输出被截在 4096 tokens**：同一个家族识别问题的较轻表现，需要 harness 的 model metadata 通道（如 `models.list[].maxOutputTokens`）才能根治；拿不到就用前缀伪装绕过。
- **wire protocol 必须匹配**：OpenAI 兼容网关要显式选 `openai` 模式，Anthropic 兼容网关走 `messages`。选错表现是 404 或空回复。
- **同名重复**：同一家族多个档位（如 `x-pro` / `x-flash`）都要显式列出，harness 不会自动按前缀展开。

- **探测并发别开太高**：一次打 8 并发会让上游排队，表现成「超时」被误判为模型失效。用 `--conc 3`，失败的再串行复测一次再下结论。
- **下线与繁忙是两种错**：`403 ... 已下线` 是真下线（必须换模型）；`429 服务繁忙`、`402 offline` 可能是临时状态，复测再定。实测一版清单里 3 个已下线（模型名不能只看列表）。

## 包内文件

| 文件 | 用途 |
|---|---|
| [scripts/gateway-probe.mjs](scripts/gateway-probe.mjs) | 并发探测模型可用性，输出 OK/FAIL + 延迟 |
| [scripts/agy-alias-proxy.mjs](scripts/agy-alias-proxy.mjs) | 模型别名代理：对外暴露 harness 认识的名字，转发时还原真实 id（解上下文预算塌陷） |
| [scripts/redact.sh](scripts/redact.sh) | 提交前敏感信息扫描 |
| [models.conf](models.conf) | 模型清单模板（按用途分组，可直接复用为其他 harness 的清单） |
| [models-alias.conf](models-alias.conf) | Antigravity 专用：`alias=model-id` 形式，配合别名代理用 |
