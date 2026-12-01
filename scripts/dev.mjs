// `npm run dev` en la raíz: arranca server/ y client/ juntos, con la salida de cada uno marcada.
// Sin dependencias. Ctrl+C detiene los dos.
import { spawn } from "node:child_process";

const COLORS = { server: "\x1b[36m", client: "\x1b[35m" };
const RESET = "\x1b[0m";

const run = (name) => {
  // Un solo comando como texto: con shell, Node no acepta argumentos sueltos sin escapar (DEP0190).
  const child = spawn("npm run dev", { cwd: new URL(`../${name}/`, import.meta.url), shell: true });
  const prefix = `${COLORS[name]}[${name}]${RESET} `;
  const pipe = (stream, out) => {
    let buffer = "";
    stream.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) out.write(`${prefix}${line}\n`);
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on("exit", (code) => {
    console.log(`${prefix}terminó (código ${code}).`);
    shutdown(code ?? 0);
  });
  return child;
};

const children = [run("server"), run("client")];
let stopping = false;
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (!child.killed) child.kill();
  setTimeout(() => process.exit(code), 300);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
