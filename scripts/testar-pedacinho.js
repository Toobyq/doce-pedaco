// Conversa de teste com o Pedacinho no MODO BÁSICO (sem IA), com o cardápio do config.js.
// Uso: node scripts/testar-pedacinho.js "frase 1" "frase 2" ...
// As frases seguem como uma conversa (ele lembra a pergunta que fez).
const fs = require("fs"), path = require("path");
const raiz = path.join(__dirname, "..");
global.window = global; global.document = { querySelector: () => null };
eval(fs.readFileSync(path.join(raiz, "assets/config.js"), "utf8"));
const S = { produtos: JSON.parse(JSON.stringify(DP_CONFIG.cardapio)), pedidos: [], clientes: [], lembretes: [], config: {}, fornada: {} };
const normal = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
let n = 0;
window.DPApp = { estado: () => S, normal, salvar() {}, confete() {}, uid: () => "u" + ++n,
  brl: (v) => "R$ " + Number(v).toFixed(2).replace(".", ","), hoje: () => "2026-12-01", addDias: (d) => d, relativo: (d) => d, lembretes: () => [] };
window.DPFornada = {}; window.DPMimos = {};
console.warn = () => {};
eval(fs.readFileSync(path.join(raiz, "assets/assistente.js"), "utf8"));
for (const f of process.argv.slice(2)) console.log("▶ " + f + "\n  " + DPAssistente.basico(f).replace(/\n/g, "\n  "));
