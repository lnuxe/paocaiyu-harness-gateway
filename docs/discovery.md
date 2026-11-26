# Adding a harness

Each harness is one file in `src/targets/` exporting `meta` and `plan(ctx)`:

```js
export const meta = { id: "name", tier: "stable", label: "Display Name" };

export async function plan({ base, keyEnv, models }) {
  return {
    warnings: [],                       // printed above the snippets
    snippets: [{ title, path, body }],  // printed, never written
    files: [{ path, content, mode }],   // written only with --write
  };
}
```

Paths starting with `~` are expanded; `mode: "append"` appends to an existing file, otherwise the file
is replaced and its previous content copied to `.bak`.

## Finding the injection points

Work from cheapest signal to most expensive, and stop at the first hit.

### 1. Look for a supported option first

```bash
<cli> --help | grep -iE 'model|provider|base|url|endpoint'
ls ~/.<product>/
```

Plenty of harnesses already support custom providers. If the docs cover it, stop here.

### 2. Scan the binary for an environment variable family

```bash
strings -a <binary> | grep -E '^[A-Z][A-Z0-9_]{4,40}$' | sort -u
```

Families appear together — `X_URL` next to `X_API_KEY`, `X_MODELS`, `X_WIRE_PROTOCOL`, `X_CA_CERT`.
Seeing the family means you have found the whole configuration surface.

Large binaries make `strings` time out. Stream with mmap instead:

```python
import mmap, re
f = open(path, "rb"); m = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
names = {x.group(0).decode() for x in re.finditer(rb"PREFIX_[A-Z0-9_]{2,30}", m)}
```

### 3. Read the startup log

Override messages state the supported surface outright:

```
Overriding CloudCodeServerURL via CLOUD_CODE_URL environment variable: "http://127.0.0.1:8788"
```

### 4. Let the error message specify the schema

Deliberately wrong values make well-written software name the field and the valid set:

```
gateway wireProtocol "chat_completions" is unsupported; must be "genai" or "openai"
Admins: set models.list[].maxOutputTokens for "..." to the model's real output limit
```

Two lines like these can close out an entire afternoon of schema guessing.

### 5. Electron apps: extract the asar

```bash
npx asar list app.asar | head -20
```

Launch defaults usually live in a single constants file (`dist/*Defaults.js`). Note that
`ElectronAsarIntegrity` pins the archive by hash, so modifying it also means fixing the integrity
value and re-signing — which is why environment variables beat file edits whenever both exist.

### 6. Read proto descriptors and symbol names

Go binaries retain field names for protobuf messages and structs:

```bash
strings -a <binary> | grep -E 'FetchAvailableModels|AdminSettings|GatewayConfig' | head
go tool nm <binary> | grep -i admin_controls | head
```

Field names alone often reveal both the config file shape and the response to fabricate.

### 7. Verify through the UI, without screenshots

Electron apps accept `--remote-debugging-port`; read the DOM rather than capturing pixels:

```js
const list = await (await fetch("http://127.0.0.1:9333/json/list")).json();
// pick the page whose url is the local server, then Runtime.evaluate to read innerText
```

This is how you count picker entries, open a dropdown, and detect silent truncation.

### 8. Interactive CLIs need a pty, not a pipe

Wizards and menus ignore piped stdin. Fork a pty, and set a wide terminal so URLs are not wrapped:

```python
import pty, fcntl, termios, struct
pty.fork()
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 60, 400, 0, 0))
text = re.sub(r"\r?\n\s*", "", buf)
```

### 9. TLS interception is the last resort

It costs a CA you must install and trust, certificate pinning to defeat, and a protocol to reimplement.
Only reach for it when the harness offers no configuration surface at all. If you do, record real
traffic first and intercept incrementally — fabricating one eligibility response is far cheaper than
reimplementing an inference protocol.

## Acceptance criteria

A harness file is done when all three hold:

1. The harness log states that models were resolved from local configuration.
2. The gateway log shows a request from that harness.
3. A real tool call succeeds end to end.
