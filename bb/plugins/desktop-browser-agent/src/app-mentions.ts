import type { BbPluginApi, PluginMentionItem } from "@get-bb/plugin-sdk";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { homedir } from "node:os";
import { promisify } from "node:util";

const run = promisify(execFile);
async function applications() {
  const roots = [join(homedir(), "Applications"), "/Applications", "/System/Applications",
    "/Applications/Utilities", "/System/Applications/Utilities", "/System/Cryptexes/App/System/Applications"];
  const groups = await Promise.all(roots.map(async root => {
    const entries = await readdir(root, {withFileTypes: true}).catch(() => []);
    return entries.filter(entry => entry.name.endsWith(".app") && (entry.isDirectory() || entry.isSymbolicLink()))
      .map(entry => join(root, entry.name));
  }));
  const paths = [...new Set([...groups.flat(), "/System/Library/CoreServices/Finder.app"])];
  return paths.map(path => ({id: createHash("sha256").update(path).digest("hex"), title: basename(path, ".app"), path}))
    .sort((a, b) => a.title.localeCompare(b.title));
}

async function resolveApp(id: string) {
  const app = (await applications()).find(item => item.id === id);
  if (!app) throw Error("Приложение больше не установлено. Выберите программу ещё раз.");
  const plist = join(app.path, "Contents", "Info.plist");
  const {stdout} = await run("/usr/bin/plutil", ["-extract", "CFBundleIdentifier", "raw", "-o", "-", plist],
    {timeout: 1000}).catch(() => ({stdout: ""}));
  const target = stdout.trim() || app.path;
  return {context: [
    "Computer use target selected by the user: " + JSON.stringify({name: app.title, target}),
    "Use this application's native UI for the task in the accompanying message. Follow the tool's normal access prompts.",
    "In Codex, use cua_repl and cua.getApp(" + JSON.stringify(target) + ").",
    ...(target === "com.google.Chrome" ? ["For browser actions in Codex use the chrome browser surface when connected; in Claude Code use Claude in Chrome when connected."] : []),
    "In Claude Code, for macOS apps use the BB Desktop & Browser Agent tools: cua_launch_app for the selected bundle, then cua_get_window_state for its window. For Chrome prefer the connected Claude in Chrome tools.",
    "If the tool or access is unavailable, report that limitation."
  ].join("\n")};
}

function resolveBrowser() {
  return {context: [
    "Computer use target selected by the user: BB in-app browser.",
    "Use the BB browser-automation skill with the desktop backend for this thread's host and BB window.",
    "Use a new task tab unless the user specifies an existing tab."
  ].join("\n")};
}


export function registerAppMentions(bb: BbPluginApi) {
  bb.ui.registerMentionProvider({
    id: "app", label: "Computer use", triggers: ["@"],
    async search({query}) {
      const term = query.trim().toLocaleLowerCase();
      if (!term) return [];
      const matches: PluginMentionItem[] = (await applications()).filter(app =>
        app.title.toLocaleLowerCase().includes(term)
      ).map(app => ({
        id: app.id, title: app.title === "Google Chrome" ? "Chrome" : app.title,
        subtitle: "Computer use", icon: app.title === "Google Chrome" ? "Globe" : "AppWindow"
      }));
      matches.sort((a, b) => Number(b.title.toLocaleLowerCase().startsWith(term)) - Number(a.title.toLocaleLowerCase().startsWith(term)));
      if ("browser".startsWith(term) || "chrome".startsWith(term) || term === "google chrome") {
        matches.splice(matches.findIndex(item => item.title === "Chrome") + 1, 0, {
          id: "browser", title: "Browser", subtitle: "Control the in-app browser", icon: "PanelTop"
        });
      }
      return matches.slice(0, 24);
    },
    async resolve(id) {return id === "browser" ? resolveBrowser() : resolveApp(id);}
  });
}
