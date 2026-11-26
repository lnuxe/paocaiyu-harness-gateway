# Antigravity（Google）注入自有网关

Antigravity 是 Electron App + 两个额外入口：CLI `agy` 和 SDK（Python `google-antigravity`）。
三者的模型后端都由同一个 Go 二进制 `language_server` 提供，所以注入点共享。

## 一、注入点：AGY_LLM_GATEWAY_* 环境变量

这是产品内置的「企业自建 LLM Gateway」配置面，属于官方支持的用法。二进制里成组的字符串：

| 变量 | 作用 |
|---|---|
| `AGY_LLM_GATEWAY_URL` | 网关地址，允许 `http://`（不强制 TLS） |
| `AGY_LLM_GATEWAY_WIRE_PROTOCOL` | **只接受 `openai` 或 `genai`** |
| `AGY_LLM_GATEWAY_API_KEY` | bearer token |
| `AGY_LLM_GATEWAY_MODELS` | 逗号分隔的模型 id 列表 |
| `AGY_LLM_GATEWAY_TIER_PRO` | 指定 Pro 档用哪个模型 id |
| `AGY_LLM_GATEWAY_TIER_FLASH_LITE` | 指定 Flash-Lite 档用哪个模型 id |
| `AGY_LLM_GATEWAY_HEADERS` | 追加自定义请求头 |
| `AGY_LLM_GATEWAY_CA_CERT` | 自签 CA |
| `AGY_LLM_GATEWAY_CLIENT_CERT` / `_CLIENT_KEY` | mTLS |
| `AGY_LLM_GATEWAY_PROXY_URL` | 出站代理 |

`wireProtocol` 传错会在启动日志里立刻报出来（这条错误是确定取值的依据）：

```
invalid admin settings: gateway wireProtocol "chat_completions" is unsupported; must be "genai" or "openai"
```

## 二、最小可用配置

```bash
AGY_LLM_GATEWAY_URL=http://127.0.0.1:8787/v1
AGY_LLM_GATEWAY_API_KEY=<GATEWAY_KEY>
AGY_LLM_GATEWAY_WIRE_PROTOCOL=openai
AGY_LLM_GATEWAY_MODELS=model-a,model-b,model-c
AGY_LLM_GATEWAY_TIER_PRO=model-a
AGY_LLM_GATEWAY_TIER_FLASH_LITE=model-b
```

配好之后 Google 账号登录、地区资格（`GOOGLE_TOS_NOT_SUPPORTED_BY_CLIENT` 之类）全部不再参与判
断，因为请求根本不走 `cloudcode` 服务。

## 三、模型清单的三档来源（决定清单从哪读）

日志会打印当前用哪一档：

| Tier | 日志 | 触发条件 |
|---|---|---|
| Tier 1 | `Resolving models from Tier 1 (Inline models.list)` | 设了 `AGY_LLM_GATEWAY_MODELS` |
| Tier 3 | `Resolving models from Tier 3 (Gateway discovery at <url>, wireProtocol: openai)` | 只设 URL、不设 MODELS，去拉 `/v1/models` |

**必须用 Tier 1。** Tier 3 有个硬限：

```
[ModelConfig] <N> custom gateway model(s) exceeded the maximum placeholder limit (32);
skipped to prevent Model enum collision
```

超过 32 个会被**整批跳过**（不是截断保留前 32），UI 里一个都不出现。所以网关模型多的场景，
必须用 `AGY_LLM_GATEWAY_MODELS` 显式列出不超过 32 个。

实测：超过 32 个时整批丢弃、日志报 `exceeded`，被跳过的数量随网关模型数变化；恰好 32 个 →
零告警。所以上限就是 32，写满即可。

## 四、已知限制

### 未识别模型家族：上下文预算塌陷，多轮对话直接终止

比输出截断更致命。模型 id 不在 LS 的内置家族表里时，除了输出被压到 4096，上下文预算也按极小值算；
历史一长，压缩器连一条消息都放不下：

```
context_summary.go:373] Checkpointing: no messages fit the executor budget,
                        compacting: no messages fit within the context token budget
E errorreport.go:282] agent executor error: pre-invocation hook: context summarization:
                      serializing trajectory for context summary: no messages fit within the context token budget
```

UI 上的表现是 `Agent terminated due to error`，重试无效（历史还在，预算还是不够）。单轮短问答能通过，
所以容易误判成网关不稳。

家族识别是**前缀匹配**，实测：

| id | 是否被识别 |
|---|---|
| `gemini-<任意>` | 是 |
| `claude-<任意>` | 是 |
| `gpt-<任意>` | 是 |
| `my-model-pro` | 否 |
| `my-model-glm` | 否 |

给清单里的 id 加 `gemini-`/`claude-`/`gpt-` 前缀即可绕过，真实 id 由[五、别名代理](#五别名代理给未知家族套上认识的前缀)还原。

### 输出被截在 4096 tokens

```
[ModelConfig] "model-a" is not a recognized model family, so its output is capped at 4096 tokens
and long edits or file writes may be cut off.
Admins: set models.list[].maxOutputTokens for "model-a" to the model's real output limit.
```

二进制里对应的是 `admin_controls` 包：`AdminSettings.AdminFileSetsModels`、
`GatewayConfig.IsEnabled`、`backfillModelsListFromTiers`、`HydrateModelsConfigDefaults`。
说明存在一个 admin 配置文件（`admin_settings.json`）能带完整 model metadata，但通过
env 只能给 id 列表。写该文件时要保证 LS 真的采纳它——写错字段会让它退回 Tier 3 discovery
（然后被 32 上限整批丢弃）。

### 显示名被内置枚举覆盖

自定义模型 id 若与内置 id 同名（`gemini-3.1-pro`、`gemini-4-argon` 等），UI 显示内置官方
名字（`Gemini 3.1 Pro`、`Gemini 4 Argon (Medium)`），但请求里的 `model` 仍是你的 id。
核对时看网关日志，不看 UI 文案。附带好处：撞名的不再触发上面那条 4096 警告。

## 五、别名代理：给未知家族套上认识的前缀

LS 侧名字与网关真实 id 分离，用 [scripts/agy-alias-proxy.mjs](../scripts/agy-alias-proxy.mjs) 做映射与还原。

conf 每行两种形式：

```
model-id                  原样透传（harness 本来就认识的家族）
alias-name=model-id       对外暴露 alias-name，转发时改写成 model-id
```

```
# --- 未知家族：加 gemini- 前缀伪装成已知家族
gemini-my-pro=my-model-pro
gemini-my-flash=my-model-flash
gemini-my-large=my-model-large
# --- 其他未知家族同理
gemini-my-glm=my-model-glm
gemini-my-kimi=my-model-kimi
gemini-my-qwen=my-model-qwen
# --- 本来就是已知家族，直通
claude-<your-model>
gpt-<your-model>
gemini-<your-model>
```

启动代理，再把 `AGY_LLM_GATEWAY_URL` 指向它：

```bash
node scripts/agy-alias-proxy.mjs --conf models-alias.conf --port 8790 --upstream http://127.0.0.1:8787
curl -s 127.0.0.1:8790/healthz        # {"ok":true,"exposed":<N>,"aliased":<M>}
```

验证别名真的被还原（看代理日志与网关日志的 model 字段）：

```bash
curl -s -X POST 127.0.0.1:8790/v1/chat/completions -H 'content-type: application/json' \
  -d '{"model":"gemini-dsv4-flash","messages":[{"role":"user","content":"hi"}],"max_tokens":8}'
# 代理: [alias] gemini-my-flash -> my-model-flash
# 网关: chat model=my-model-flash-><upstream>/my-model-flash -> 200
```

注入成功后 LS 日志里 `not a recognized model family` 计数应为 0，`no messages fit within the
context token budget` 也应消失；再跑一次多步工具任务确认。

代价：UI 显示别名。别名不与内置枚举同名时原样显示（`gemini-dsv4-pro`），与内置同名时显示官方名。
两侧名字都记在 conf 里，核对时以代理日志为准。

## 六、三条入口怎么用

App 与 CLI 都要把 `AGY_LLM_GATEWAY_URL` 指到别名代理（如 `http://127.0.0.1:8790/v1`），SDK 直连真实网关即可。

### App（图形界面，模型选择器可选）

用启动器包一层 env（App 必须从安装位置启动，env 才会传给 language_server）：

```bash
osascript -e 'tell application "Antigravity" to quit'; sleep 2
AGY_LLM_GATEWAY_URL=... AGY_LLM_GATEWAY_MODELS=... \
  nohup /Applications/Antigravity.app/Contents/MacOS/Antigravity --remote-debugging-port=9333 &
```

验证 UI 真的列出了模型（不截图，直接读 DOM）：

```js
// CDP: /json/list 找到 127.0.0.1 那页，点 [data-model-label] 后读取菜单项
[...document.querySelectorAll('[data-model-label]')].map(e => e.innerText)
```

### CLI（`agy`）

同一套 env 直接生效，模型用 `--model` 指定：

```bash
AGY_LLM_GATEWAY_*... agy --model model-a -p "任务" --dangerously-skip-permissions
```

无头模式下工具需要权限放行，否则会报 `no output produced — a tool required the "command"
permission that headless mode cannot prompt for`。

两个 CLI 坑：prompt 只从 `-p` / `--print` 读，直接跟位置参数会报 `unexpected argument`；
`--model` 要确认传到了真正的 agy，被中间 wrapper 吞掉时表现为「切模型无效但请求照样成功」。

`AGY_LLM_GATEWAY_MODELS` 只认纯逗号分隔的 id 列表：传 JSON 会被自己的逗号切开，变成一堆残缺 id，
表现为模型缺失而不是格式错误。

### SDK（Python）

完全绕开 language_server，不需要任何 env：

```python
from google.antigravity import Agent, LocalOpenAIAgentConfig
Agent(LocalOpenAIAgentConfig(model="model-a", base_url="http://127.0.0.1:8787/v1"))
```

适合纯 API 场景；要 UI 就必须走前面两条。

## 七、备用注入点：CLOUD_CODE_URL

如果只想改域名、不改 provider，还有一条（已实测生效）：

```
I server.go:2846] Overriding CloudCodeServerURL via CLOUD_CODE_URL environment variable: "http://127.0.0.1:8788"
```

允许 `http://`，可以在协议层插自己的桥（伪造 `loadCodeAssist`、`fetchAvailableModels`、
`streamGenerateContent`）。但这条路要自己实现整套 cloudcode proto，成本远高于
`AGY_LLM_GATEWAY_*`，只在必须保留原生协议（例如要原生 Gemini 请求格式）时才用。

## 八、排查清单

| 现象 | 原因 |
|---|---|
| UI 里一个自定义模型都没有 | 走了 Tier 3 且超 32 被整批丢弃 |
| 有模型但一用就 404 | `wireProtocol` 与网关协议不匹配 |
| 有模型但回复被截断 | 4096 上限（见上） |
| 对话一长就 `Agent terminated due to error` | 模型家族未被识别 → 上下文预算塌陷，用别名代理 |
| 短问答正常、多轮工具任务崩 | 同上；单轮短回答不代表通过 |
| 改了 env 没变化 | App 未完全退出，或从错误的 bundle 路径启动 |
| 仍提示未登录 | env 没传进 language_server（检查 `ps eww <ls pid>`） |
| 关闭 App 后重新打开又连不上 | 普通快捷方式启动，没带 `AGY_*`；用 launcher，或把这些变量写进用户环境变量 |

## 九、Windows 落地

`inject antigravity --write` 在 Windows 上生成
`%USERPROFILE%\bin\antigravity-gateway.cmd`。它会先找
`%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe`，找不到再退到
`%ProgramFiles%\Antigravity\Antigravity.exe`。

**如果希望开始菜单/桌面图标直接启动也走网关**，把同一组变量写进用户环境变量，而不是只放在启动脚本里：

```cmd
setx AGY_LLM_GATEWAY_URL "http://127.0.0.1:8790/v1"
setx AGY_LLM_GATEWAY_API_KEY "%GATEWAY_KEY%"
setx AGY_LLM_GATEWAY_WIRE_PROTOCOL "openai"
setx AGY_LLM_GATEWAY_MODELS "gemini-...,..."
setx AGY_LLM_GATEWAY_TIER_PRO "..."
setx AGY_LLM_GATEWAY_TIER_FLASH_LITE "..."
```

`setx` 只影响之后启动的进程；改完先把所有 `Antigravity.exe` 和 `language_server.exe` 退干净，
再重新打开。Windows 的 LS 日志在：

```
%APPDATA%\Antigravity\logs\language_server.log
```

验证：

```cmd
findstr /C:"Resolving models from" "%APPDATA%\Antigravity\logs\language_server.log"
rem 期望：Tier 1 (Inline models.list)
```

**开机自启别用带 `pause` 的交互脚本**，计划任务会一直停在那里。把「网关 + 别名代理」写成无窗口脚本，
再注册登录任务：

```cmd
schtasks /create /tn "llm-gateway-services" /sc onlogon /rl limited /f ^
  /tr "\"%USERPROFILE%\bin\start-llm-gateway-services.cmd\""
```

`start-llm-gateway-services.cmd` 内部只用后台启动，不要 `pause`。App 本身不建议开机自启：
登录后手动用 launcher 打开，确认选择器里出现模型即可。

如果模型 id 是 `deepseek-*` 这类未识别家族，先按[五、别名代理](#五别名代理给未知家族套上认识的前缀)
把 `AGY_LLM_GATEWAY_URL` 指向别名代理，否则多轮任务会因上下文预算塌陷而终止。
