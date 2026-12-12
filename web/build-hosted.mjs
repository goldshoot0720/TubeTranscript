import { build } from "esbuild";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

await mkdir("../public/static", {recursive:true});
await build({entryPoints:{studio:"hosted.jsx"}, outdir:"../public/static", bundle:true, minify:true,
  format:"esm", splitting:true, chunkNames:"chunks/[name]-[hash]", jsx:"automatic", charset:"utf8", legalComments:"eof"});
await copyFile("../static/style.css","../public/static/style.css");
await copyFile("../static/earthrise.webp","../public/static/earthrise.webp");
await copyFile("../static/coast.webp","../public/static/coast.webp");
const html = await readFile("../static/index.html","utf8");
await writeFile("../public/index.html",html.replace("</head>",'<link rel="stylesheet" href="/static/studio.css"></head>')
  .replace("<script defer",'<script type="module"'));
