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
  const bytes = file === "app.js" ? Buffer.from(webBrand(await artifact.text())) : Buffer.from(await artifact.arrayBuffer());
  await emit(file, bytes);
}

function webBrand(source) {
  return source
    .replaceAll(/(?:\/)?assets\/(?:openrtv-icon\.svg|andesplay-icon\.svg|memoriaplay-icon\.svg|rtvcplay-icon\.png)/g, "/assets/rtvcplay-icon.png")
    .replaceAll(/Open RTV Colombia|AndesPlay|MemoriaPlay/g, "RTVCPlay")
    .replaceAll(/ANDESPLAY|MEMORIAPLAY/g, "RTVCPLAY")
    .replaceAll('>Open<span class="brand-name-light">RTV', '>RTVC<span class="brand-name-light">Play')
    .replaceAll(/>(?:Andes|Memoria)<span/g, ">RTVC<span");
}

const from = (file) => readFile(join(root, file));
const critical = [
  core + "/api.js", "./community.js", "./device.js", "./player.js",
  "./catalog.js", mobile + "/app.js", "./navigation.js", "./pwa.js"
];
const imports = (paths) => paths.map((path) => "import " + JSON.stringify(path) + ";").join("\n");

await Promise.all([
  bundle("app.js", imports(critical)),
  bundle("styles.css", [mobile + "/styles.css", "./web.css"].map((file) => '@import "' + file + '";').join("\n")),
  from("node_modules/hls.js/dist/hls.min.js").then((bytes) => emit("hls.light.min.js", bytes)),
  from("node_modules/altcha/dist/altcha.js").then((bytes) => emit("altcha.js", bytes)),
  from("node_modules/hls.js/LICENSE").then((bytes) => emit("licenses/hls.js.txt", bytes, false)),
  from("node_modules/altcha/LICENSE.txt").then((bytes) => emit("licenses/altcha.txt", bytes, false)),
  ...["manifest.webmanifest", "icons/rtvcplay-192.png", "icons/rtvcplay-512.png", "service-worker.js"].map(async (file) =>
    emit(file, await from(file), false)),
  from(mobile + "/index.html").then((bytes) => emit("index.html", Buffer.from(webBrand(bytes.toString())), false)),
  from("icons/rtvcplay-192.png").then((bytes) => emit("assets/rtvcplay-icon.png", bytes, false))
]);
