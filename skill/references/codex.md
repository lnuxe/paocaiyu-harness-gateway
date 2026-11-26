# Codex 接自有网关

Codex 用 `~/.codex/config.toml`，支持多 provider 并列，可随时切换。

## 注入点

```toml
model = "model-a"                       # 当前模型
model_provider = "mygateway"            # 指向下面定义的 provider
model_catalog_json = "~/.codex/my-catalog.json"   # 模型清单（决定选择器里有什么）
model_reasoning_effort = "high"

[model_providers.mygateway]
name = "My Gateway"
base_url = "<GATEWAY_BASE>/v1"
wire_api = "responses"                  # responses | completions
requires_openai_auth = false            # 自建网关必须 false，否则会强塞 OpenAI 登录态
env_key = "GATEWAY_KEY"                 # 环境变量名，key 本身不落这个文件
```

- `wire_api = "responses"` 走 OpenAI Responses API；网关只支持 chat completions 时改 `"completions"`。
- `requires_openai_auth = false` 是关键：设 true 会要求 ChatGPT 账号。
- 凭证走 `env_key`（环境变量名），不要用 `[model_providers.X.http_headers]` 写 `Authorization = "Bearer ..."`：Codex 不对该段做环境变量展开，写进去的是字面量，认证失败后极易被改成真实 key 留在文件里。
- provider 可并列多个（官方的、内网的、本地的），`model_provider` 切一行即可。

## 模型清单：model_catalog_json

只配 provider 只能让 Codex「能跑」，选择器里仍是官方模型。要让自己模型出现在列表里，
必须给 catalog 文件：

```json
{
  "models": [
    {
      "slug": "model-a",
      "display_name": "Model A",
      "description": "内部网关模型",
      "context_window": 131072,
      "max_context_window": 131072,
      "auto_compact_token_limit": 100000,
      "default_verbosity": "low",
      "support_verbosity": true,
      "apply_patch_tool_type": "freeform",
      "web_search_tool_type": "text",
      "input_modalities": ["text"],
      "supports_parallel_tool_calls": true,
      "truncation_policy": { "mode": "tokens", "limit": 10000 },
      "supported_reasoning_levels": ["low", "medium", "high"],
      "default_reasoning_level": "high",
      "shell_type": "default",
      "visibility": "list",
      "supported_in_api": true,
      "priority": 10
    }
  ]
}
```

字段说明（实测完整条目有 35+ 个键，以上是最小可用子集）：

| 字段 | 作用 |
|---|---|
| `slug` | **必须与网关 model id 完全一致**，否则请求里的 model 对不上 |
| `display_name` / `description` | 选择器显示的文案 |
| `context_window` / `max_context_window` | 上下文长度，影响自动压缩阈值 |
| `auto_compact_token_limit` | 何时触发压缩 |
| `input_modalities` | `["text"]` 或含 `"image"`；不写会让图片附件报错 |
| `apply_patch_tool_type` | `freeform`（模型直接出 patch）或 `function` |
| `supports_parallel_tool_calls` | 并行工具调用 |
| `truncation_policy` | 工具输出截断策略 |
| `visibility` | `list` 才出现在选择器里 |
| `priority` | 排序权重 |

## 验证

网关日志要出现 `ua=codex` 一类标识 + 请求 200；然后：

```bash
codex exec "用 shell 执行 echo CODEX_OK"
```

## 注意

- catalog 里 `slug` 拼错不会报错，只表现为「选了模型但请求 404」。
- 改 `model_catalog_json` 后重启 codex 进程；正在跑的 TUI 不重读。
- 有的版本会把 catalog 缓存在 `~/.codex/` 下，改文件后确认 mtime 变了。
