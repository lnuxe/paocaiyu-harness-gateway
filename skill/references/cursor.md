# Cursor 注入自有网关

Cursor 把 agent 端点编译进产物，没有 provider 配置面。唯一的路径是改 bundle + 修校验值 + 重签名。
完整可执行实现见开源项目 paocaiyu-harness-gateway 的 src/targets/cursor.js（生成 cursor-localmode 脚本）。

## 三个必须同时成立的步骤

只做第一步会白屏。

1. **翻转编译期开关**：workbench.desktop.main.js 里 localMode:!1 改成 localMode:!0。
   文件里必须恰好一处；多或少都说明版本变了，要停下来重新定位。等长替换，文件大小不变。
2. **重算 product.json 的校验值**：checksums["vs/workbench/workbench.desktop.main.js"]
   = bundle 的 SHA-256，base64 编码并去掉尾部 =。不同步则启动即拒绝加载。
3. **重签名**：codesign --remove-signature 后 codesign --force --deep --sign -（adhoc）。

## 路径

```
$APP    = /Applications/Cursor.app          （可用 CURSOR_APP 覆盖，双开时指定）
bundle  = $APP/Contents/Resources/app/out/vs/workbench/workbench.desktop.main.js
product = $APP/Contents/Resources/app/product.json
rel     = vs/workbench/workbench.desktop.main.js
```

注意是 out/vs/workbench/，不是 out/vs/code/electron-sandbox/workbench/。

## 生效的环境变量

补丁只打开开关，端点仍由环境决定：

```bash
open -a Cursor --env CURSOR_LOCAL_AGENT_BASE_URL="http://127.0.0.1:8787/v1" \
               --env CURSOR_LOCAL_AGENT_API_KEY="$GATEWAY_KEY"
```

CURSOR_LOCAL_AGENT_HEADERS 可附加自定义头。App 不读 shell rc，必须从启动命令带入；
从 Finder 启动会丢环境。

## 状态判定

| flag | checksum | 含义 |
|---|---|---|
| on | ok | 补丁生效 |
| off | ok | 未打补丁 |
| on | mismatch | 半途失败，先 revert |
| mixed | * | 出现多/零处 localMode，版本布局变了 |

升级后 flag 回到 off、checksum 变回官方值，需要重打。

## 维护协议

- 打补丁前把 bundle 与 product.json 备份到 ~/.cursor-localmode，这是唯一回滚来源（除非重装）
- revert 后签名是 adhoc，想恢复官方签名只能重装
- 每次 Cursor 升级后固定跑 cursor-localmode check || cursor-localmode apply
- 改的是 vendor 产物，属于实验性支持：布局一变就要重新定位常量

## 为什么不用别的办法

改 asar（ElectronAsarIntegrity 锁定哈希）与改 bundle 是同类操作，但 bundle 是明文 JS、
校验值在 product.json 里可写，代价最小。TLS 拦截要自签 CA + 处理 pinning，且 Cursor 的
agent 流量走 WebSocket，成本远高于一次等长替换。
