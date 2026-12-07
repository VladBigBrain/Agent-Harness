// Chrome starts one host per extension connection. Each profile has its own socket.
const net = require("node:net");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

process.umask(0o077);
const directory = path.join(os.homedir(), ".bb-chrome-tabs");
fs.mkdirSync(directory, {recursive: true, mode: 0o700});
const endpoint = path.join(directory, crypto.randomUUID() + ".sock");
const pending = new Map();
let input = Buffer.alloc(0);
const server = net.createServer(socket => {
  socket.setEncoding("utf8");
  socket.setTimeout(5000, () => socket.destroy());
  const id = crypto.randomUUID();
  let body = "";
  let sent = false;
  socket.on("error", () => socket.destroy());
  socket.on("close", () => pending.delete(id));
  socket.on("data", chunk => {
    if (sent || (body += chunk).length > 8192) return socket.destroy();
    if (!body.includes("\n")) return;
    try {
      const request = JSON.parse(body);
      if (!["search", "read"].includes(request.method)) return socket.destroy();
      sent = true;
      pending.set(id, socket);
      const data = Buffer.from(JSON.stringify({...request, id}));
      const header = Buffer.alloc(4);
      header.writeUInt32LE(data.length);
      process.stdout.write(Buffer.concat([header, data]));
    } catch { socket.destroy(); }
  });
});
server.listen(endpoint);
process.stdin.on("data", chunk => {
  input = Buffer.concat([input, chunk]);
  while (input.length >= 4) {
    const size = input.readUInt32LE();
    if (size > 1024 * 1024) return process.exit(1);
    if (input.length < size + 4) break;
    const data = input.subarray(4, size + 4);
    input = input.subarray(size + 4);
    const reply = JSON.parse(data.toString("utf8"));
    pending.get(reply.id)?.end(data);
    pending.delete(reply.id);
  }
});
process.on("exit", () => { try { fs.unlinkSync(endpoint); } catch {} });
process.on("SIGTERM", () => process.exit());
process.stdin.on("end", () => process.exit());
