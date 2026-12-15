import { mkdir, readdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

const destination = resolve(process.argv[2]);
const objects = {};
async function encode(folder, prefix) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = folder + "/" + entry.name;
    const name = prefix + "/" + entry.name;
    if (entry.isDirectory()) await encode(path, name);
    else objects[name] = gzipSync(await readFile(path), { level: 9 }).toString("base64");
  }
}
await encode("dist", "");
const assets = "const assets = " + JSON.stringify(objects) + ";\n";
const telegram = (await readFile("worker/telegram.mjs", "utf8")).replace("export async function telegramInbox", "async function telegramInbox");
const worker = (await readFile("worker/index.mjs", "utf8")).replace(/^import .+;\n/gm, "");
await mkdir(destination + "/dist/server", { recursive: true });
await mkdir(destination + "/.openai", { recursive: true });
await writeFile(destination + "/dist/server/index.js", assets + telegram + "\n" + worker);
await copyFile(".openai/hosting.json", destination + "/.openai/hosting.json");
