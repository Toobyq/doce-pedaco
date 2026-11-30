// Gera um quadro 1920×1080 por cena (texto à esquerda, celular com a tela à direita).
// Uso: node quadros.mjs <raiz do projeto> <pasta de saída>
import puppeteer from "puppeteer-core";
import fs from "fs";
import path from "path";
const [raiz, saida] = process.argv.slice(2);
fs.mkdirSync(saida, { recursive: true });
let cenas = JSON.parse(fs.readFileSync(path.join(raiz, "apresentacao/roteiro-video.json"), "utf8"));
cenas = Array.isArray(cenas) ? cenas : cenas.cenas;
const icone = fs.readFileSync(path.join(raiz, "assets/icon.svg"), "utf8");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const html = (c, i) => `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Caveat:wght@600&family=Fraunces:opsz,wght@9..144,700&family=Source+Serif+4:opsz,wght@8..60,400&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0}
body{width:1920px;height:1080px;background:#fdf7f3;position:relative;overflow:hidden;font-family:"Source Serif 4",Georgia,serif;color:#3a2420}
.borda{position:absolute;inset:12px;border:2px solid #f0c9d3;border-radius:44px}
.bola1{position:absolute;right:-180px;top:-220px;width:620px;height:620px;border-radius:50%;background:#fbe3ea}
.bola2{position:absolute;left:-230px;bottom:-300px;width:560px;height:620px;border-radius:50%;background:#dff2e8}
.logo{position:absolute;left:118px;top:104px;display:flex;align-items:center;gap:30px}
.selo{width:126px;height:126px;border-radius:50%;background:#fbe3ea;display:grid;place-items:center;box-shadow:0 0 0 8px #fdeef2 inset}
.selo svg{width:80px;height:80px}
.marca{font-family:Fraunces,serif;font-weight:700;font-size:50px;line-height:.98}
.marca span{display:block;color:#e898ad}
.texto{position:absolute;left:118px;top:318px;width:880px}
.chamada{font-family:Caveat,cursive;font-size:50px;color:#d4688a}
h1{font-family:Fraunces,serif;font-weight:700;font-size:84px;line-height:1.12;margin:14px 0 30px}
p{font-size:36px;line-height:1.45;color:#5b3d36}
.pontos{position:absolute;left:118px;top:914px;display:flex;gap:28px;align-items:center}
.pontos i{width:20px;height:14px;border-radius:8px;background:#e7a4b8}
.pontos i.feito{background:#d4688a}.pontos i.agora{width:38px;background:#d4688a}
.cel{position:absolute;left:1190px;top:46px;width:476px;height:990px;border-radius:84px;background:#2f1a17;padding:18px;box-shadow:0 30px 60px rgba(80,40,40,.18)}
.tela{width:100%;height:100%;border-radius:68px;overflow:hidden;background:#fff;position:relative}
.tela img{width:100%;display:block}
.ilha{position:absolute;left:50%;top:26px;transform:translateX(-50%);width:146px;height:34px;border-radius:20px;background:#120a09}
</style></head><body>
<div class="bola1"></div><div class="bola2"></div><div class="borda"></div>
<div class="logo"><div class="selo">${icone}</div><div class="marca">doce<span>pedaço</span></div></div>
<div class="texto"><div class="chamada">${esc(c.chamada)}</div><h1>${esc(c.titulo)}</h1><p>${esc(c.narracao)}</p></div>
<div class="pontos">${cenas.map((_, k) => `<i class="${k < i ? "feito" : k === i ? "agora" : ""}"></i>`).join("")}</div>
<div class="cel"><div class="tela"><img src="file://${path.join(raiz, "apresentacao/telas", c.tela + ".jpg")}"><div class="ilha"></div></div></div>
</body></html>`;

const b = await puppeteer.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--allow-file-access-from-files"] });
const pg = await b.newPage();
await pg.setViewport({ width: 1920, height: 1080 });
for (const [i, c] of cenas.entries()) {
  const arq = path.join(saida, `q${i}.html`);
  fs.writeFileSync(arq, html(c, i));
  await pg.goto("file://" + arq, { waitUntil: "networkidle0" });
  await pg.evaluate(() => document.fonts.ready);
  await pg.screenshot({ path: path.join(saida, `q${i}.png`) });
  console.log("quadro", i);
}
await b.close();
