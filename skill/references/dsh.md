# DSH 接自有网关

DSH 是插件化 harness，模型能力由 `@deepseek-ai/dsh-llm-pi-ai` 插件提供，配置走
profile 的 patch overlay，不碰源码。

## 注入点

`~/.dsh/profiles/<profile>/cordis.patch.yml`：

```yaml
- id: llm-pi-ai
  name: "@deepseek-ai/dsh-llm-pi-ai"
  config:
    providers:
      mygateway:
        apiKeyEnv: MY_GATEWAY_KEY        # 从环境变量取 key，不落盘
        api: openai-completions          # openai-completions | anthropic-messages
        baseURL: "<GATEWAY_BASE>/v1"
        compat:
          supportsDeveloperRole: false   # 网关不认 developer role 时关掉
          maxTokensField: max_tokens     # 网关用 max_tokens 而非 max_completion_tokens
        models:
          - id: model-a
            input: [text]
            reasoning: true              # 支持思考链
          - id: model-b
            input: [text]
          - id: model-c
            input: [text, image]         # 多模态
```

## 多 provider 并列

一个 profile 里可以并列多个（内网 / 本地 / 官方），会话内按 provider 选：

```yaml
      internal-a:
        apiKeyEnv: INTERNAL_A_KEY
        api: openai-completions
        baseURL: "<INTERNAL_LLM_ENDPOINT>/v1"
      local:
        apiKeyEnv: LOCAL_KEY
        api: openai-completions
        baseURL: "http://127.0.0.1:8787/v1"
```

## 关键字段

| 字段 | 作用 |
|---|---|
| `apiKeyEnv` | 指向环境变量名（**不是 key 本身**），key 只存在 shell 环境里 |
| `api` | 协议：`openai-completions` / `anthropic-messages` |
| `baseURL` | 端点，通常带 `/v1` |
| `compat.supportsDeveloperRole` | 网关不认 `developer` role 时设 false（否则 400） |
| `compat.maxTokensField` | 网关用 `max_tokens` 还是 `max_completion_tokens` |
| `models[].input` | 支持的模态，`[text]` / `[text, image]` |
| `models[].reasoning` | 该模型是否输出思考链 |

## 验证

```bash
pnpm dsh --profile <profile> "用 shell 执行 echo DSH_OK"
```

网关日志确认请求 200 且带工具 schema。

## 注意

- patch overlay 是追加合并，不要在 patch 里重写整个插件配置。
- `apiKeyEnv` 拼错不会报错，表现为 401；注意环境变量要在启动 dsh 的那个 shell 里 export。
- 改 patch 后要重启 dsh 进程（或按 profile 重新加载）。
