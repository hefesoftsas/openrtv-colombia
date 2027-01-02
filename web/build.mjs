import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompress, gzip, constants } from "node:zlib";
import { promisify } from "node:util";

const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, "build");
const mobile = "../mobile/src/main/assets/www";
const core = "../core/src/main/assets/www";
const gzipAsync = promisify(gzip);
const brotliAsync = promisify(brotliCompress);

async function emit(file, bytes, compress = true) {
  const path = join(out, file);
  await mkdir(dirname(path), { recursive: true });
  const operations = [writeFile(path, bytes)];
  let compressed;
  if (compress) {
    const [br, gz] = await Promise.all([
      brotliAsync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }),
      gzipAsync(bytes, { level: 9 })
    ]);
    compressed = br.length;
    operations.push(writeFile(path + ".br", br), writeFile(path + ".gz", gz));
  }
  await Promise.all(operations);
  console.log(file + " " + bytes.length + " B" + (compressed ? " · Brotli " + compressed + " B" : ""));
}

async function bundle(file, source, format = "iife") {
  const entry = join(root, ".bundle-" + file);
  const result = await Bun.build({
    entrypoints: [entry], target: "browser", format,
    files: { [entry]: source }, minify: true, env: "disable"
  });
  if (!result.success) throw new AggregateError(result.logs, "No se pudo compilar " + file);
  const artifact = result.outputs[0];
  await emit(file, Buffer.from(await artifact.arrayBuffer()));
}

const from = (file) => readFile(join(root, file));
const critical = [
  core + "/api.js", core + "/watch-party.js", "./community.js", "./device.js", "./player.js",
  "./catalog.js", "./offline-client.js", "./assistant-launch.js", mobile + "/app.js", "./navigation.js", "./pwa.js", "./notifications.js"
];
const imports = (paths) => paths.map((path) => "import " + JSON.stringify(path) + ";").join("\n");

async function bundleServer(input, output) {
  const result = await Bun.build({
    entrypoints: [join(root, input)], target: "node", format: "esm", env: "disable"
  });
  if (!result.success) throw new AggregateError(result.logs, "No se pudo compilar " + input);
  await emit(output, Buffer.from(await result.outputs[0].arrayBuffer()), false);
}

await Promise.all([
  bundleServer("mcp-server.mjs", "mcp-runtime.mjs"),
  bundleServer("notifications-server.mjs", "notifications-runtime.mjs"),
  bundleServer("watch-party-server.mjs", "watch-party-runtime.mjs"),
  bundle("app.js", imports(critical)),
  bundle("service-worker.js", 'import "./service-worker.js";'),
  bundle("styles.css", [mobile + "/styles.css", "./web.css"].map((file) => '@import "' + file + '";').join("\n")),
  from("node_modules/hls.js/dist/hls.min.js").then((bytes) => emit("hls.light.min.js", bytes)),
  from("node_modules/altcha/dist/altcha.js").then((bytes) => emit("altcha.js", bytes)),
  from("node_modules/hls.js/LICENSE").then((bytes) => emit("licenses/hls.js.txt", bytes, false)),
  from("node_modules/altcha/LICENSE.txt").then((bytes) => emit("licenses/altcha.txt", bytes, false)),
  ...["manifest.webmanifest", "icons/openrtv-192.png", "icons/openrtv-512.png", "icons/openrtv-maskable.png"].map(async (file) =>
    emit(file, await from(file), false)),
  from(mobile + "/index.html").then((bytes) => emit("index.html", bytes, false)),
  from(core + "/assets/openrtv-icon.svg").then((bytes) => emit("assets/openrtv-icon.svg", bytes, false))
]);
