# Harness 逆向手法（新增一家时按这个顺序做）

目标永远是同一组问题：**endpoint 从哪来 / 凭证从哪来 / 模型清单从哪来**。
按成本从低到高试，命中即停。

## 1. 先看官方提供的面（成本最低）

```bash
<cli> --help | grep -i -E 'model|provider|base|url|endpoint'
ls ~/.<product>/            # 找 settings.json / config.toml / cli-config.json
```

很多 harness 本来就支持自定义 provider，这一步能命中就不用往下走。

## 2. 字符串扫描找环境变量族

```bash
strings -a <binary> | grep -E '^[A-Z][A-Z0-9_]{4,40}$' | sort -u | head -100
```

按前缀聚簇最有效——同一族往往成组出现（如 `AGY_LLM_GATEWAY_URL` / `_API_KEY` /
`_MODELS` / `_WIRE_PROTOCOL` / `_CA_CERT`），看到一族就等于找到整套注入接口。

大二进制（>100MB）用 `strings` 会超时，改用 mmap 扫：

```python
import mmap, re
f = open(path, "rb"); m = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
names = {x.group(0).decode() for x in re.finditer(rb"AGY_[A-Z0-9_]{2,30}", m)}
```

## 3. 跑起来看日志

启动一次，抓日志里的 override 句子，这类句子直接暴露可覆盖项：

```bash
grep -i -E 'overrid|via env|from env|endpoint' <log>
```

实测有价值的例子：

```
Overriding CloudCodeServerURL via CLOUD_CODE_URL environment variable: "http://127.0.0.1:8788"
```

## 4. 用报错反推 schema

配置错了，好的实现会直接告诉你字段路径：

```
invalid admin settings: gateway wireProtocol "chat_completions" is unsupported; must be "genai" or "openai"
[ModelConfig] ... Admins: set models.list[].maxOutputTokens for %q to the model's real output limit
```

**逐个试取值**是获取枚举最快的方式：给一个明显错误的值，让程序把合法值告诉你。

## 5. Electron app：解 asar 找硬编码常量

```bash
npx asar list app.asar | head
# 关键文件常是 dist/<something>Defaults.js，里面全是启动参数常量
```

注意 `ElectronAsarIntegrity`：asar 被 SHA-256 锁定，改包体必须同时改 `Info.plist` 里的
integrity 并重签名。所以**优先走环境变量**，改 asar 是最后手段。

## 6. 二进制里的 proto / struct 名

Go 编译产物的 symbol 表和 proto 描述符会留下完整字段名：

```bash
strings -a <binary> | grep -E 'FetchAvailableModels|AdminSettings|GatewayConfig' | head
go tool nm <binary> 2>/dev/null | grep admin_controls | head
```

能读到 `models.list`、`maxOutputTokens`、`defaultAgentModelId` 这类字段时，
就可以伪造响应或写对配置文件。

## 7. UI 侧验证（不截图）

Electron app 加 `--remote-debugging-port=9333`，用 CDP 读 DOM 拿选择器内容：

```js
const list = await (await fetch("http://127.0.0.1:9333/json/list")).json();
// 找 type=page 且 url 是本机端口的那页，Runtime.evaluate 读 innerText
```

比截图可靠：能拿到隐藏项、能点开下拉后读菜单、能数清条数。

## 8. TUI 程序：pty 驱动而非管道

交互式 CLI（登录向导、模型选择菜单）不读管道 stdin。用 `pty.fork()`，并设置宽列避免
URL 被终端折行截断：

```python
import pty, fcntl, termios, struct
pty.fork()
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 60, 400, 0, 0))
text = re.sub(r"\r?\n\s*", "", buf)   # 去掉折行再接起来
```

## 9. 最后才是 MITM

需要：自签 CA + 系统信任 + 处理 pinning + 伪造响应。除非目标强制 TLS 到官方域名且没有
任何 env 注入点，否则不要走这条。若确实要，注意：

- 伪造 `loadCodeAssist` 这类资格接口比伪造整个推理协议便宜得多
- 记录原始请求/响应（record 模式）再逐步转 intercept，比一上来就拦更稳
- 证书 SAN 要覆盖所有用到的子域

## 判断「注入真的成功」的三个硬证据

1. 日志说清单来自本地/自建源（如 `Tier 1 (Inline models.list)`），而不是远程拉取
2. 网关日志出现该 harness 的 UA
3. 端到端跑通一次真实工具调用（不是只回一句话）
