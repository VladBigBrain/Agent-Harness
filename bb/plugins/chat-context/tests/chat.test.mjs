import {test, after} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtemp, mkdir, readFile, writeFile, rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createHash} from "node:crypto";
import {termsFor, renderBody, partsOf} from "../conversations.ts";

const dir = await mkdtemp(join(tmpdir(), "bb-chat-context-test-"));
process.env.CODEX_HOME = join(dir, "codex");
process.env.CLAUDE_CONFIG_DIR = join(dir, "claude");
const codexPath = join(dir,"codex/sessions/2026/12/07");
const claudePath = join(dir,"claude/projects/test");
await Promise.all([mkdir(codexPath, {recursive:true}), mkdir(claudePath, {recursive:true})]);
const writeLines = (file, records) => writeFile(file,records.map(r => JSON.stringify(r)).join("\n"));
await writeLines(join(codexPath,"rollout-test.jsonl"), [
  {type:"session_meta",payload:{id:"dev-id",cwd:"/tmp/CodexProject"}},
  {type:"event_msg",payload:{type:"user_message",message:"Synthetic Native request"}},
  {type:"event_msg",payload:{type:"agent_message",message:"Native answer"}}
]);
await writeLines(join(claudePath,"cc-id.jsonl"), [
  {type:"custom-title",customTitle:"Synthetic Claude Developer"},
  {type:"user",cwd:"/tmp/ClaudeProject",message:{content:"Question for Claude"}},
  {type:"assistant",message:{content:[{type:"thinking",thinking:"excluded"},{type:"text",text:"Code answer"}]}},
  {type:"user",message:{content:[{type:"tool_result",content:"excluded"}]}}
]);
const longReply = "😀ч".repeat(20_000) + "FIN";
await writeLines(join(claudePath,"cc-long.jsonl"), [
  {type:"user",message:{content:"Read a long answer"}},
  {type:"assistant",message:{content:[{type:"text",text:longReply}]}}
]);
const {default: plugin} = await import("../server.ts");
after(() => rm(dir, {recursive: true, force: true}));

test("routes native aliases to the correct provider", () => {
  assert.deepEqual(termsFor("Claude Code проЕкт","claude-code"),["проект"]);
  assert.deepEqual(termsFor("claude","claude-code"),[]);
  assert.equal(termsFor("Codex","claude-code"),null);
});
test("splits Unicode text without losing or breaking characters", () => {
  const input = "аб😀😀x".repeat(50);
  const parts = partsOf(input,5);
  assert.equal(parts.join(""),input);
  assert.ok(parts.every(p => !/[\uD800-\uDBFF]$/.test(p)));
});

function harness() {
  const native = new DatabaseSync(":memory:");
  const db = {prepare:s => native.prepare(s),transaction:f => (...args) => {
    native.exec("BEGIN"); try {const out = f(...args); native.exec("COMMIT"); return out;}
    catch (e) {native.exec("ROLLBACK"); throw e;}
  }};
  const providers = new Map();
  let cli;
  plugin({
    storage:{database:()=>db,migrate:(_,ss)=>ss.forEach(s=>native.exec(s))},
    ui:{registerMentionProvider:p=>providers.set(p.id,p)},
    cli:{register:c=>{cli=c;}},log:{warn:()=>{}}
  });
  return {providers,cli,db:native,close:()=>native.close()};
}
test("registers only local mention providers and has no browser app or RPC surface",async () => {
  const h=harness();
  try {
    const pkg=JSON.parse(await readFile(new URL("../package.json",import.meta.url),"utf8"));
    assert.equal(pkg.bb.app,undefined);
    assert.deepEqual([...h.providers.keys()].sort(),["claude-code","codex"]);
  } finally {h.close();}
});
test("native providers search fixture files and return actual user and assistant messages",async () => {
  const h=harness();
  try {
    for(const [source,answer] of [["codex","Native answer"],["claude-code","Code answer"]]){
      const provider=h.providers.get(source);
      const [item]=await provider.search({query:"synthetic"});
      assert.ok(item,source);
      const {context}=await provider.resolve(item.id);
      assert.ok(context.includes(answer));
      assert.ok(!context.includes("excluded"));
    }
  } finally {h.close();}
});
test("long selected chats remain readable in full through the plugin CLI",async () => {
  const h=harness();
  try {
    const {context}=await h.providers.get("claude-code").resolve("cc-long");
    const [,handle]=context.match(/chat-context read (\w{64})/);
    const parts=partsOf(renderBody([{role:"user",text:"Read a long answer"},{role:"assistant",text:longReply}]));
    for (let i=0;i<parts.length;i++){
      assert.deepEqual(await h.cli.run(["read",handle,String(i+1)]),{exitCode:0,stdout:parts[i]});
    }
    assert.equal((await h.cli.run(["read",handle,"999"])).exitCode,1);
    assert.equal((await h.cli.run(["read","wrong","1"])).exitCode,1);
  } finally {h.close();}
});
test("preserves legacy local handles and declines old web snapshots without deleting stored rows",async () => {
  const h=harness();
  try {
    const value="old text 👋";
    const add=h.db.prepare("INSERT INTO parts VALUES (?, ?, ?, ?)");
    for(const source of ["Claude","Codex","ChatGPT","Claude Code"]){
      const key=createHash("sha256").update(source).update("\0").update(value).digest("hex");
      add.run(key,1,"old ",Date.now()+60_000);
      add.run(key,2,"text 👋",Date.now()+60_000);
      const result=await h.cli.run(["read",key,"2"]);
      if(["Codex","Claude Code"].includes(source)) assert.deepEqual(result,{exitCode:0,stdout:"text 👋"});
      else assert.equal(result.exitCode,1);
    }
    assert.equal(h.db.prepare("SELECT count(*) AS n FROM parts").get().n,8);
  } finally {h.close();}
});
