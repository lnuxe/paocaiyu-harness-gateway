# Claude Code 接自有网关

Claude Code 原生支持 Anthropic 兼容端点，全靠环境变量，不需要改任何文件（写进 shell rc 即持久）。

## 注入点

| 变量 | 作用 |
|---|---|
| `ANTHROPIC_BASE_URL` | Anthropic 兼容端点（注意：DeepSeek 官方要给 `https://api.deepseek.com/anthropic`，带路径后缀） |
| `ANTHROPIC_AUTH_TOKEN` | bearer；也可用 `ANTHROPIC_API_KEY`（行为略有差异，token 更通用） |
| `ANTHROPIC_MODEL` | 主模型 |
| `ANTHROPIC_DEFAULT_OPUS_MODEL` | 选 opus 档时实际用的模型 |
| `ANTHROPIC_DEFAULT_SONNET_MODEL` | 选 sonnet 档时实际用的模型 |
| `ANTHROPIC_DEFAULT_HAIKU_MODEL` | 选 haiku 档时实际用的模型（后台小任务，务必配便宜的） |

## 配置样例

写进 `~/.zshrc`：

```bash
export ANTHROPIC_BASE_URL="https://api.deepseek.com/anthropic"
export ANTHROPIC_AUTH_TOKEN="$DEEPSEEK_API_KEY"
export ANTHROPIC_MODEL="deepseek-chat"
export ANTHROPIC_DEFAULT_OPUS_MODEL="deepseek-chat"
export ANTHROPIC_DEFAULT_SONNET_MODEL="deepseek-chat"
export ANTHROPIC_DEFAULT_HAIKU_MODEL="deepseek-chat"
```

接自建网关（OpenAI 兼容）时，需要网关侧有 Anthropic 兼容入口（`/v1/messages`），
或者用一层协议翻译（OpenAI `/v1/chat/completions` ←→ Anthropic `/v1/messages`）：

```bash
export ANTHROPIC_BASE_URL="$GATEWAY_BASE/anthropic"
export ANTHROPIC_AUTH_TOKEN="<GATEWAY_KEY>"
```

## 三档模型的意义

Claude Code 内部按 `opus/sonnet/haiku` 三档调度：
- opus/sonnet：主对话、复杂修改
- haiku：标题生成、命令建议、后台分类等高频小任务

只配 `ANTHROPIC_MODEL` 会让这些小任务也走贵模型（或被官方默认值顶掉）。三档都指向自己
的模型是完整做法。

## 验证

```bash
claude --debug 2>&1 | grep -i base_url
```

或直接跑一个会打印的会话：

```bash
claude -p "用 bash 执行 echo CLAUDE_OK"
```

网关侧要看到 `/v1/messages`（或翻译层）请求 200。

## 注意

- 改 `~/.zshrc` 后必须新开终端，或 `source ~/.zshrc`；已在跑的会话不读新值。
- `ANTHROPIC_API_KEY` 与 `ANTHROPIC_AUTH_TOKEN` 同时存在时行为不同（前者会带 `x-api-key`，
  后者带 `Authorization: Bearer`）。自建网关多为 Bearer，用 `AUTH_TOKEN`。
- 模型名必须与网关 `/v1/models` 里的一致，不会自动映射。
