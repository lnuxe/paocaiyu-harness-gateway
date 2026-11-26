<div align="center">

# paocaiyu-harness-gateway

**你网关里的模型，出现在你本来就在用的那个 agent 的选择器里。**

读一次 `/v1/models`，把每个 harness 真正认的配置渲染出来，然后退场。<br>
不起代理、不留常驻进程、不多一跳——请求直接发到你自己的网关。

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A518-339933.svg)](package.json)
[![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)
[![Harnesses](https://img.shields.io/badge/harnesses-5-informational.svg)](#支持的-harness)
[![English](https://img.shields.io/badge/README-English-blue.svg)](README.md)

</div>

## 快速开始

**1 · 确认网关活着，看看它有什么。**

```bash
# 4000 是 LiteLLM 默认端口，换成你网关实际监听的端口
npx paocaiyu-harness-gateway list --base http://127.0.0.1:4000/v1
```

**2 · 搞清楚哪些模型真的能答。** 列表里有 ≠ 能用——网关经常把已下线、计费异常、或上游会拒它的
条目也列出来：

```bash
npx paocaiyu-harness-gateway probe --base http://127.0.0.1:4000/v1 --top 20
```

**3 · 渲染配置，先看一眼。** 默认干跑，不加 `--write` 什么都不写：

```bash
npx paocaiyu-harness-gateway inject codex --base http://127.0.0.1:4000/v1
npx paocaiyu-harness-gateway inject codex --base http://127.0.0.1:4000/v1 --write   # 落盘并留 .bak
```

或者看看这台机器现在配成了什么样：

```bash
npx paocaiyu-harness-gateway doctor
```

## 它做什么

**每个 harness 出厂时都只带一份自家后端才能提供的模型清单。** 如果你自己跑网关——LiteLLM、
one-api、vLLM、Ollama、公司代理——这些模型在选择器里根本看不见，而 harness 会一直要求你登录一个
你可能压根没有的厂商账号。

**这个工具读你的清单，写出每个 harness 认的配置。** 按那个 harness 真正读的格式、真正会校验的
字段。五个 harness，五种机制，一个输入。

**探测不是可选项。** 有好几个 harness 只要遇到一个坏条目，就会截断甚至整份拒掉清单——Antigravity
对超过 32 条的发现结果直接整批丢弃。只用 `/v1/models` 拼出来的 catalog，会把这个风险带进每一次
会话。

## 适用范围

把一个 harness 指向你自己运营、或已获授权使用的网关，作用在你自己控制的机器上。本项目只负责配置
客户端，不提供、不代理、不分享任何模型服务的访问权。有两个 target 会动到厂商自有的配置面——
Antigravity 用的是产品本身已经暴露的企业设置，Cursor 改的是你自己那份副本——所以两个都标注为
实验性。

## 支持的 harness

<table>
<tr><td>

**Claude Code** · **Codex** · **DSH** · **Antigravity** · **Cursor**

</td></tr>
</table>

| Harness | 等级 | 验证版本 | 机制 |
|---|---|---|---|
| **Claude Code** | stable | 2.1.71 | 环境变量（`ANTHROPIC_BASE_URL` 等） |
| **Codex** | stable | 0.167.1 | `config.toml` 的 provider 段 + 模型 catalog |
| **DSH** | stable | 0.2.1-alpha.2 | profile patch overlay（`cordis.patch.yml` 的 providers） |
| **Antigravity** | experimental | 2.35.2 | `AGY_LLM_GATEWAY_*` 环境变量面，未文档化 |
| **Cursor** | experimental | 3.31.15 | 产物补丁（`localMode`）+ 重签名 |

**stable** 指这个机制是 harness 官方文档化的配置项；**experimental** 指它在表里这版可用，下一版
可能就没了。版本列是每个 target 最后一次验证的构建号，详见[版本漂移](#版本漂移)。

## 怎么拼起来的

每个 harness 解析的永远是同样三样东西。搞清楚每样从哪来，这个 harness 就可配了——而第三样才是
真正的杠杆：

| 面 | 要回答的问题 | 常见载体 |
|---|---|---|
| endpoint | 请求发到哪 | 环境变量、配置里的 base_url、硬编码常量 |
| 凭证 | 用什么身份 | 环境变量、配置里的 header、keychain、OAuth |
| **模型清单** | 选择器里能显示什么 | 服务端接口、本地 catalog 文件、编译进二进制的枚举 |

**当模型清单能由本地提供时，harness 就不再向厂商校验资格**——凭证退化成占位值，模型解析这一步
根本不会去访问厂商的域名。这就是为什么喂一份 catalog 比换一个 URL 更有效：只换 URL，harness 仍然
会去问厂商「有哪些模型」。

## 命令

```bash
pcg list    [--base URL] [--json]                  # 把 /v1/models 按家族分组
pcg probe   [--base URL] [--top N] [--conc N]      # 对每个模型发一次真请求
pcg inject  <target> [--base URL] [--key-env NAME] [--models a,b] [--write]
pcg doctor                                         # 当前配置成了什么样
```

`--base` 接受 `http://host:port` 或 `http://host:port/v1`；不传 flag 时从环境变量读 `GATEWAY_BASE`
和 `GATEWAY_KEY`。

**`probe` 比看上去重要。** 只用 `/v1/models` 拼出来的 catalog 会带上死条目，请求时才失败；而好几个
harness 只要遇到一个坏条目，就会截断甚至整份拒掉。`probe` 对每个候选发一次真实 chat completion，
报状态和延迟。

**`inject` 默认是干跑：** 只打印片段和目标路径。`--write` 才落盘，并且把原文件备份成 `.bak`。

## 各家说明

### Claude Code

**只有环境变量，没别的：**

```bash
export ANTHROPIC_BASE_URL="http://127.0.0.1:4000"
export ANTHROPIC_AUTH_TOKEN="$GATEWAY_KEY"
export ANTHROPIC_MODEL="my-model"
export ANTHROPIC_DEFAULT_OPUS_MODEL="my-model"
export ANTHROPIC_DEFAULT_SONNET_MODEL="my-model"
export ANTHROPIC_DEFAULT_HAIKU_MODEL="my-fast-model"
```

**它说的是 Anthropic 协议。** OpenAI 兼容网关前面得有一层 Anthropic 路由（`/v1/messages`）——
LiteLLM 自带一个，`inject claude-code` 会去探它，探不到会警告。

**haiku 档记得挂个小模型。** 它驱动标题生成和命令补全，触发频率远高于你的主模型。

### Codex

**`inject codex` 渲染一个 provider 段加一份 catalog：**

```toml
model = "my-model"
model_provider = "paocaiyu"
model_catalog_json = "~/.codex/paocaiyu-catalog.json"

[model_providers.paocaiyu]
base_url = "http://127.0.0.1:4000/v1"
wire_api = "completions"
requires_openai_auth = false
env_key = "GATEWAY_KEY"   # 这里写的是变量名，key 本身不落盘
```

**`requires_openai_auth = false` 是不让 Codex 索要厂商账号的关键。** catalog json 才是把选择器填满
的东西——只配 provider 段，模型能用但不会出现在列表里。

**`slug` 必须和网关的模型 id 完全一致。** 写错的表现是请求时 404，不是配置报错。只有你的网关实现了
Responses API 时才用 `wire_api = "responses"`；多数 OpenAI 兼容网关暴露的是 chat completions。

### DSH

**profile patch overlay，所以插件配置是扩展而不是覆盖：**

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

**`apiKeyEnv` 写的是变量名，永远不是 key 本身。** `compat` 存在是因为各家网关对 developer role 的
支持和接受的 token 上限字段名不一样。

### Antigravity（实验性）

**language server 暴露了一套由环境变量驱动的企业网关配置面：**

```bash
AGY_LLM_GATEWAY_URL="http://127.0.0.1:4000/v1"
AGY_LLM_GATEWAY_API_KEY="$GATEWAY_KEY"
AGY_LLM_GATEWAY_WIRE_PROTOCOL="openai"     # 只接受 "openai" 或 "genai"
AGY_LLM_GATEWAY_MODELS="model-a,model-b"   # 最多 32 个
AGY_LLM_GATEWAY_TIER_PRO="model-a"
AGY_LLM_GATEWAY_TIER_FLASH_LITE="model-b"
```

**环境变量必须真的进到 language server 里**，所以要写启动脚本拉起 App，而不是从桌面双击。
`inject antigravity` 会把那个 launcher 渲染出来，并检测已安装的版本。

**Windows 上有两种落法。** `inject antigravity --write` 会生成
`%USERPROFILE%\bin\antigravity-gateway.cmd`，由它解析
`%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe`。如果你希望开始菜单/桌面图标直接启动也生效，
把同一组变量用 `setx` 写进用户环境变量；变量只在新进程启动时读取，所以改完必须完全退出
Antigravity 再打开。

**模型 id 不属于内置家族时**（例如 `deepseek-*`），language server 会按未知家族处理：输出卡在
4096 token，上下文预算也会塌陷，多轮任务会以 `no messages fit within the context token budget`
终止。用 [skill/scripts/agy-alias-proxy.mjs](skill/scripts/agy-alias-proxy.mjs) 暴露
`gemini-`/`claude-`/`gpt-` 前缀的别名，再把 `AGY_LLM_GATEWAY_URL` 指向代理；完整步骤见
[skill/references/antigravity.md](skill/references/antigravity.md)。

**上限 32 个模型。** `AGY_LLM_GATEWAY_MODELS` 超了会被截断；更糟的是，如果你压根不传这个清单，
服务端会退回到从 `/v1/models` 发现模型，而一次超过 32 条的发现结果会被**整批丢弃**（选择器里
一个都不出现）。所以永远显式传清单。

**撞上内置名字。** 模型 id 如果和内置家族重名，UI 会显示内置的那个官方标签，但请求里带的仍是你的
id。核对时看网关日志，别看选择器上的文字。

**三个入口共用这套配置面：**

| 入口 | 怎么用 |
|---|---|
| App | 用上面的 launcher 启动，模型出现在选择器里 |
| CLI `agy` | 同一套环境变量；模型用 `--model`，提示词用 `-p` |
| Python SDK | 完全不用环境变量：`LocalOpenAIAgentConfig(model=..., base_url=...)` |

**两个 CLI 坑提前说：** 提示词只能从 `-p`/`--print` 读，直接跟一个位置参数会被拒；无头模式下每次
工具调用都要显式给权限 flag，否则跑到一半会死在 "a tool required the command permission that
headless mode cannot prompt for"。

**`AGY_LLM_GATEWAY_MODELS` 只认纯逗号分隔的列表。** 传 JSON 会按它自己的逗号被切开，变成一堆
残缺 id，表现出来像「模型缺失」而不是格式错误。

### Cursor（实验性）

**Cursor 把 agent 的端点在编译期烤进了 workbench 产物。** 构建期开关是 `localMode:!1`，翻成
`localMode:!0` 之后 agent 就会去读 `CURSOR_LOCAL_AGENT_BASE_URL`。由此带来两个连带后果：
`product.json` 里记着这个产物的 SHA-256，必须同步改掉；App 还必须重新签名，否则拒绝加载。

**`inject cursor --write` 生成一个脚本，把整套流程和撤销都包了：**

```bash
cursor-localmode status    # 版本、flag、校验值、签名状态
cursor-localmode apply     # 备份、翻 flag、同步校验值、adhoc 重签
cursor-localmode check     # 需要重打时退出码为 2
cursor-localmode revert    # 从备份还原原始产物
```

然后用环境变量启动它——App 不会读你的 shell rc：

```bash
open -a Cursor --env CURSOR_LOCAL_AGENT_BASE_URL="http://127.0.0.1:4000/v1" \
               --env CURSOR_LOCAL_AGENT_API_KEY="$GATEWAY_KEY"
```

**每次 Cursor 升级都会替换产物，补丁和签名一起失效。** 升级后固定跑一次
`cursor-localmode check || cursor-localmode apply`，并且留着备份目录（`~/.cursor-localmode`）——
不重装的话，那是回到干净产物的唯一路径。

**双开两个 Cursor**（一个打过补丁、一个原版）只要各自给 `CURSOR_APP` 和 `CURSOR_BACKUP_DIR` 就
行；备份文件名是写死的，两个产物共用一个目录会让 `revert` 还原错文件。

**这是唯一一个改动厂商二进制的 target。** 补丁是一个字符的常量翻转，文件大小不变；脚本在改完之后
会自校验 flag 和校验值，任何一项不匹配就回滚；你不主动执行它，它什么都不会做。但它终究改的是厂商
的文件，也是产物布局一变就第一个挂掉的地方。

## 验证配置

**选择器显示什么不算证据。** 对每个 harness 来说，可靠的信号是「模型解析发生在本地」加「请求真的到了
你的网关」：

| Harness | 本地解析的证据 | 请求的证据 |
|---|---|---|
| Claude Code | `claude --debug` 里 base url 是你自己的 | 网关日志出现该会话 |
| Codex | provider 和 catalog 都加载了 | 网关日志出现配置的 UA |
| DSH | 会话事件里出现你自己的 provider id | 网关日志出现该请求 |
| Antigravity | language server 日志里出现 `Resolving models from Tier 1 (Inline models.list)` | 网关日志出现 `ua=antigravity` |
| Cursor | `cursor-localmode status` 报 localMode on、checksum ok | 网关日志出现该请求 |

**然后跑一次真实的工具调用。** 一个能回答「你好」但调不动工具的模型，不算接好了：

```bash
<harness> "run: echo OK"
```

## 版本漂移

**`pcg inject` 会把已安装的构建号打在验证版本旁边**，两者不一致时给警告：

```
target: antigravity  [experimental]  1 models  2.35.2  (validated on 2.35.2)
```

**把这个数字当成一个日期，不是承诺。** 真正决定风险的是这个 target 依赖哪个面：

| target | 依赖什么 | 风险 | 怎么看出它变了 |
|---|---|---|---|
| Claude Code | 文档化的环境变量 | 低 | 变量改名的话第一次请求就报错 |
| Codex | 文档化的 `config.toml` 字段 | 低 | 未知键会被拒；catalog schema 可能加必填字段 |
| DSH | 插件配置 schema | 低 | profile 加载时就会校验 overlay |
| Antigravity | 未文档化的环境变量族 + 模型枚举 | 高 | language server 日志不再出现 `Tier 1 (Inline models.list)` |
| Cursor | 出厂产物的字节布局 | 最高 | `cursor-localmode status` 报 `mixed`，或 `check` 退出码非 0 |

**patch 版本保持安静，minor 给提示，major 直接要求重走一遍发现流程。** 这些都不是证据——唯一的
证据是真的有请求落到你的网关上。

**某个 target 升级后不工作了，别凭印象打补丁。** [docs/discovery.md](docs/discovery.md) 把可用方法
按成本从低到高排了一遍，前两级——先找官方支持的选项，再对二进制做 strings 扫描——能定案大部分
情况。

## 限制

- **只支持 OpenAI 兼容。** 你的网关必须提供 `/v1/models` 和 `/v1/chat/completions`。只有 Anthropic
  端点的网关能用于 Claude Code，其余几家不行。
- **每个 target 都绑定一个 harness 版本。** [版本漂移](#版本漂移) 讲了怎么检测、坏了怎么办。
- **输出长度可能被限制。** 对不认识的模型家族，harness 会限制输出长度——Antigravity 把这类模型卡在
  4096 输出 token。这是 harness 侧的元数据缺口，不是网关的问题。
- **本项目不处理任何对厂商的认证。** 它的前提是你已经有一个网关。

## 与同类项目的关系

**「本地网关」这条路已经很成熟了。** [magpie](https://github.com/yetone/magpie)（约 42k）、
[claude-code-router](https://github.com/musistudio/claude-code-router)（约 38k）、
[opencodex](https://github.com/lidge-jun/opencodex)（约 19k）做的都是「站在 agent 和模型提供方之间」
这件事，而且覆盖的客户端比本项目多得多——magpie 一家就列了八十多个。

**它们很好地解决了另一个问题：** 起一个本地网关，让所有 agent 走它，额度用完了自动换账号。代价是
需要一个常驻进程，而且这个进程要待在请求路径上。

**本项目走另一条路：** 读一次你的网关，把每个 harness 本来就认的配置渲染出来，然后就退场。不留进程、
不做代理、不多一跳——请求直接发到你配的那个网关。你手上留下的是一个能读、能 diff、能改的文件。

**要账号轮换、要跨多家提供方的协议转换、要菜单栏一键切换，用 magpie 或 claude-code-router。** 你
已经有一个网关、只希望它的模型出现在选择器里、并且希望改动越小越好，用这个。

**有两个 target 与那些项目重叠**——Antigravity 的环境变量面和 Cursor 的产物开关都不是秘密，magpie
两个都实现了。本项目多出来的部分是**失败细节**：超过 32 个模型会被整批丢弃而不是截断、不认识的模型
家族会让上下文预算塌陷、以及决定一个 Cursor 补丁能否扛过重启的那套校验值与重签名顺序。这些写进了
[docs/discovery.md](docs/discovery.md) 和 [docs/harnesses.md](docs/harnesses.md)，而不是埋在代码里。

## 中文操作手册（skill/）

**`skill/` 是同一份材料，做成了可直接安装的 agent skill**，用中文写，比英文文档再深一层：每个
harness 的完整配置样例、重启方式、证明「模型解析发生在本地」的那行日志关键字，以及最耗时间的几个
故障模式。

```bash
cp -r skill ~/.agents/skills/llm-gateway-injection    # 或 ~/.claude/skills/
```

**做成 skill 而不是纯文档**，是为了你说「把我们的模型接进某个 IDE」时 agent 能自己加载它。两部分相互
独立：这里的 CLI 和那里手册描述的是同一批接入面，各自都能单独用。英文版 README 见
[README.md](README.md)。

## 开发

```bash
git clone https://github.com/lnuxe/paocaiyu-harness-gateway && cd paocaiyu-harness-gateway
node src/cli.js list --base http://127.0.0.1:4000/v1    # 直接从源码跑，无需安装
```

**零运行时依赖、纯 ESM、Node 18+。** `src/targets/<harness>.js` 每个文件导出 `meta` 和一个
`plan()`，`plan()` 返回 `{ warnings, snippets, files }`；加一个新 harness 就是加一个这样的文件，
再在 `src/cli.js` 的 `TARGETS` 里登记一行。

## 许可

MIT

