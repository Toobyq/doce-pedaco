// Captura a tela do Pedacinho editando o cardápio (iPhone 390×844 @2x), com dados de exemplo locais.
import puppeteer from "puppeteer-core";
const [base, saida] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
// sem nuvem: o caderninho roda só com os exemplos deste navegador de teste
await p.evaluateOnNewDocument(() => {
  Object.defineProperty(window, "DP_CONFIG", { configurable: true, set(v) { v.nuvem = { url: "", chave: "" }; Object.defineProperty(window, "DP_CONFIG", { value: v, writable: true, configurable: true }); }, get() { return undefined; } });
});
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
await p.goto(base + "/painel.html", { waitUntil: "networkidle0" });
await p.type("#bv-nome", "Ju"); await p.click('[data-acao="exemplos"]'); await espera(800);
await p.evaluate(() => { const S = DPApp.estado(); S.config.tourVisto = new Date().toISOString(); DPApp.salvar(); location.hash = "#cardapio"; });
await p.reload({ waitUntil: "networkidle0" }); await espera(1500);
await p.evaluate(() => DPAssistente.abrir()); await espera(600);
await p.evaluate(() => DPAssistente.enviar("adiciona brigadeiro gourmet no cardápio")); await espera(900);
await p.evaluate(() => DPAssistente.enviar("5")); await espera(3500);
// como aparece no celular dela, logada (a IA ligada); e rola para mostrar a conversa desde a pergunta dela
await p.evaluate(() => { document.querySelector("#pc-modo").textContent = "inteligência ligada ✨"; const m = document.querySelector("#pc-msgs"); m.querySelector(".pc-msg.ele").style.display = "none"; m.scrollTop = 0; });
await espera(400);
await p.screenshot({ path: saida, type: "jpeg", quality: 92 });
await b.close();
console.log("capturado:", saida);
