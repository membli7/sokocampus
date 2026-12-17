// Optional loopback-only transport for WSL2 NAT when MySQL runs on Windows.
// Each accepted socket has its own child process. Neither side reads credentials.
const { createServer, connect } = require("node:net");
const { spawn } = require("node:child_process");
const port = Number(process.argv[2] || 33306);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid local MySQL port");
if (process.platform === "win32") {
  const db = connect(port, "127.0.0.1");
  db.on("error", () => process.exit(1));
  process.stdin.pipe(db).pipe(process.stdout);
  db.on("close", () => process.exit());
} else {
  createServer((socket) => {
    const child = spawn("node.exe", ["scripts/wsl-mysql.cjs", String(port)], {
      stdio: ["pipe", "pipe", "inherit"],
    });
    child.stdin.on("error", () => socket.destroy());
    socket.on("error", () => socket.destroy());
    socket.on("close", () => child.kill());
    child.on("error", () => socket.destroy());
    child.on("exit", () => socket.destroy());
    socket.pipe(child.stdin);
    child.stdout.pipe(socket);
  }).listen(port, "127.0.0.1", () => console.log("WSL MySQL relay ready on loopback", port));
}
