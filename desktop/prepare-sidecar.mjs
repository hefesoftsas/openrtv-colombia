import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const web = resolve(root, "../web");
const platforms = {
  darwin: ["darwin", "apple-darwin"],
  linux: ["linux", "unknown-linux-gnu"],
  win32: ["windows", "pc-windows-msvc"]
};
const [hostBun, hostRust] = platforms[process.platform] || [];
const hostArch = { arm64: "aarch64", x64: "x86_64" }[process.arch];
const target = (process.env.OPENRTV_DESKTOP_TARGET ?? process.env.RTVC_DESKTOP_TARGET) || hostArch + "-" + hostRust;
const [arch, ...platformParts] = target.split("-");
const rustPlatform = platformParts.join("-");
const bunPlatform = Object.values(platforms).find(([, rust]) => rust === rustPlatform)?.[0];
const bunArch = { aarch64: "arm64", x86_64: "x64" }[arch];
if (!hostBun || !bunPlatform || !bunArch) throw new Error("Plataforma de escritorio no disponible.");

const binDir = resolve(root, "src-tauri/binaries");
await mkdir(binDir, { recursive: true });
const output = resolve(binDir, "openrtv-server-" + arch + "-" + rustPlatform + (bunPlatform === "windows" ? ".exe" : ""));
for (const args of [
  ["run", "build"],
  ["build", "--compile", "--format=esm", "--minify", "--env=disable",
    "--no-compile-autoload-dotenv", "--no-compile-autoload-bunfig",
    "--target=bun-" + bunPlatform + "-" + bunArch,
    "--asset", "./build", "./server.mjs", "--outfile", output]
]) {
  const child = Bun.spawn([process.execPath, ...args], { cwd: web, stdout: "inherit", stderr: "inherit" });
  if (await child.exited !== 0) process.exit(child.exitCode || 1);
}
