// Detect the installed build of each harness so a target can say whether it still
// runs against the version it was validated on.
import { execFileSync } from "node:child_process";

function sh(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", timeout: 4000, stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

const semver = (s) => (String(s).match(/(\d+)\.(\d+)\.(\d+)/) || []).slice(1).join(".");
const plist = (app) => sh("/usr/libexec/PlistBuddy", ["-c", "Print :CFBundleShortVersionString", app + "/Contents/Info.plist"]);

function windowsAntigravityVersion() {
  const roots = [
    "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
    "HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
    "HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
  ];
  for (const root of roots) {
    const out = sh("reg", ["query", root, "/s", "/f", "Antigravity"]);
    // Per-user installs often omit DisplayVersion; the version then trails DisplayName.
    const m =
      out.match(/DisplayName\s+REG_SZ\s+Antigravity\s+([0-9.]+)/i) ||
      out.match(/DisplayVersion\s+REG_SZ\s+([0-9.]+)/i);
    if (m) return m[1];
  }
  return "";
}

const DETECT = {
  "claude-code": () => semver(sh("claude", ["--version"])),
  codex: () => semver(sh("codex", ["--version"])),
  dsh: () => semver(sh("dsh", ["--version"])),
  antigravity: () =>
    process.platform === "win32" ? windowsAntigravityVersion() : plist("/Applications/Antigravity.app"),
  cursor: () => plist("/Applications/Cursor.app"),
};

export function detectVersion(id) {
  const fn = DETECT[id];
  if (!fn) return "";
  try {
    return fn() || "";
  } catch {
    return "";
  }
}

// A patch release rarely moves an injection surface; a major one usually does.
export function driftLevel(installed, validated) {
  if (!installed || !validated) return "unknown";
  if (installed === validated) return "same";
  const a = installed.split(".").map(Number);
  const b = validated.split(".").map(Number);
  if (a[0] !== b[0]) return "major";
  if (a[1] !== b[1]) return "minor";
  return "patch";
}

// Empty when the install matches the validated baseline closely enough to stay quiet.
export function driftMessage(id, installed, validated) {
  const level = driftLevel(installed, validated);
  if (level === "same" || level === "patch" || level === "unknown") return "";
  if (level === "minor") {
    return id + " " + installed + " is newer than the validated " + validated + " (minor); apply, then confirm with the verify step";
  }
  return id + " " + installed + " is a major jump from the validated " + validated + "; treat the output as a starting point and re-run discovery if it does not take effect";
}
