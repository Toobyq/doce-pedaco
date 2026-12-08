// Gera as artes do Instagram a partir do molde instagram-artes.html.
// Uso (com o servidor local na raiz do projeto: python3 -m http.server 8765 --bind 127.0.0.1):
//   node instagram-artes.mjs http://127.0.0.1:8765 ../instagram
// Precisa do puppeteer-core e do Google Chrome instalado.
import puppeteer from "puppeteer-core";
import { execFileSync } from "node:child_process";
import { mkdirSync, unlinkSync } from "node:fs";
const [base, saida] = process.argv.slice(2);
mkdirSync(saida, { recursive: true });
const b = await puppeteer.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
const p = await b.newPage();
await p.setViewport({ width: 1200, height: 2000, deviceScaleFactor: 1 });
await p.goto(base + "/apresentacao/ferramentas/instagram-artes.html", { waitUntil: "networkidle0" });
await p.evaluate(() => document.fonts.ready);
for (const id of await p.$$eval(".arte", (els) => els.map((e) => e.id))) {
  const png = `${saida}/${id}.png`;
  await (await p.$("#" + id)).screenshot({ path: png });
  // JPEG de boa qualidade (o Instagram recomprime; PNG só para a foto de perfil)
  if (id !== "perfil") { execFileSync("ffmpeg", ["-v", "error", "-y", "-i", png, "-q:v", "2", `${saida}/${id}.jpg`]); unlinkSync(png); }
  console.log("✓", id);
}
await b.close();
