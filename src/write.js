import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export function expand(p) {
  return p.startsWith("~") ? path.join(os.homedir(), p.slice(1)) : p;
}

// Files that look like executables get the executable bit; everything else stays 0644.
function isExecutable(target, content) {
  return content.startsWith("#!") || target.includes("/bin/");
}

// Write one file from a plan entry. Always keeps a .bak of the previous content.
export function writeFiles(entry) {
  const target = expand(entry.path);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  let backup = "";
  if (fs.existsSync(target)) {
    backup = target + ".bak";
    fs.copyFileSync(target, backup);
  }
  const content =
    entry.mode === "append" && fs.existsSync(target)
      ? fs.readFileSync(target, "utf8").replace(/\s*$/, "\n\n") + entry.content
      : entry.content;
  fs.writeFileSync(target, content);
  if (isExecutable(target, entry.content)) fs.chmodSync(target, 0o755);
  return { path: target, backup };
}
