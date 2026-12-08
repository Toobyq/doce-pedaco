/* ============================================================
   Doce Pedaço — timer do forno
   Ela bota a forma no forno, toca em "Começar" e pode ir fazer
   outra coisa: o caderninho avisa na metade do tempo, quando
   faltar pouco e quando estiver pronto.
   - App aberto: contagem na tela, som, vibração e alarme.
   - Celular bloqueado/app fechado: notificação pela nuvem
     (Web Push). Os avisos ficam agendados na tabela "avisos"
     e a função "avisos" do Supabase manda na hora certa.
   ============================================================ */
(() => {
"use strict";

const CFG = window.DP_CONFIG || {};
const CHAVE_PUB = (CFG.nuvem || {}).avisos || "";   // chave PÚBLICA das notificações (VAPID)
const K_ATIVOS = "docepedaco:forno";
const K_PUSH = "docepedaco:forno-push";
const RECEITAS_PADRAO = [
  { id: "r-brw", nome: "Brownie", min: 28, ico: "🟫" },
  { id: "r-ck", nome: "Cookies", min: 12, ico: "🍪" },
  { id: "r-bolo", nome: "Bolo", min: 40, ico: "🎂" },
  { id: "r-pote", nome: "Massa do bolo no pote", min: 30, ico: "🧁" }
];
const ICONES = ["🟫", "🍪", "🎂", "🧁", "🥧", "🍰", "🍫", "🥐", "🍞", "🔥"];

const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const A = () => window.DPApp;
const S = () => A() && A().estado();
const z2 = (n) => String(n).padStart(2, "0");
const hora = (ms) => { const d = new Date(ms); return `${z2(d.getHours())}:${z2(d.getMinutes())}`; };
const uid = () => "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- dados ---------- */
let ativos = ler(K_ATIVOS, []);
function ler(k, padrao) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? padrao; } catch { return padrao; } }
function guardar() { localStorage.setItem(K_ATIVOS, JSON.stringify(ativos)); }
function dados() {
  const s = S(); if (!s) return { receitas: RECEITAS_PADRAO, historico: [] };
  if (!s.forno || !Array.isArray(s.forno.receitas)) s.forno = { receitas: JSON.parse(JSON.stringify(RECEITAS_PADRAO)), historico: (s.forno && s.forno.historico) || [] };
  if (!Array.isArray(s.forno.historico)) s.forno.historico = [];
  return s.forno;
}
const pushLigado = () => localStorage.getItem(K_PUSH) === "1";

/** os avisos de uma fornada: metade, quase pronto, pronto e "ainda no forno?" */
function planos(t) {
  const total = t.fim - t.inicio, min = total / 60000, L = [];
  if (min >= 10) L.push({ tipo: "metade", quando: t.inicio + total / 2, titulo: `🔄 Metade do tempo: ${t.nome}`, corpo: `Se a receita pede, gira a forma. Faltam ${Math.round(min / 2)} min.` });
  const antes = min >= 8 ? 5 : min >= 3 ? 1 : 0;
  if (antes) L.push({ tipo: "quase", quando: t.fim - antes * 60000, titulo: `⏰ Faltam ${antes} min: ${t.nome}`, corpo: "Já separa a luva e o palito pra conferir 🧤" });
  L.push({ tipo: "fim", quando: t.fim, titulo: `✅ ${t.nome} pronto!`, corpo: "Hora de tirar do forno 🧤 Toque aqui pra marcar." });
  L.push({ tipo: "insistir", quando: t.fim + 2 * 60000, titulo: `🔥 Ainda no forno? ${t.nome}`, corpo: "Já passou 2 min do tempo. Tirou? Toque pra marcar." });
  return L;
}

/* ---------- som e vibração ---------- */
let ctx = null, alarmeSom = null;
function audio() {
  try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === "suspended") ctx.resume(); } catch { ctx = null; }
  return ctx;
}
function bip(f, d = .2, q = 0, vol = .35) {
  const c = audio(); if (!c) return;
  const o = c.createOscillator(), g = c.createGain(), t0 = c.currentTime + q;
  o.type = "sine"; o.frequency.value = f;
  g.gain.setValueAtTime(.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + .02); g.gain.exponentialRampToValueAtTime(.0001, t0 + d);
  o.connect(g).connect(c.destination); o.start(t0); o.stop(t0 + d + .05);
}
const vibrar = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch { /* sem vibração */ } };
function somAviso() { bip(880, .16); bip(1175, .22, .2); vibrar([200, 100, 200]); }
function somPronto() { [784, 988, 1175, 1568].forEach((f, i) => bip(f, .24, i * .18, .45)); vibrar([400, 150, 400, 150, 700]); }
function tocarAlarme() {
  pararAlarme(); let n = 0; somPronto();
  alarmeSom = setInterval(() => { if (++n > 40) return pararAlarme(); somPronto(); }, 2200); // toca por ~1,5 min
}
function pararAlarme() { clearInterval(alarmeSom); alarmeSom = null; vibrar(0); }

/* ---------- tela acesa enquanto ela está na tela do forno ---------- */
let trava = null;
async function manterTela(ligar) {
  try {
    if (ligar && !trava && "wakeLock" in navigator && document.visibilityState === "visible") { trava = await navigator.wakeLock.request("screen"); trava.addEventListener("release", () => { trava = null; }); }
    if (!ligar && trava) { await trava.release(); trava = null; }
  } catch { trava = null; }
}

/* ---------- nuvem: agendar avisos para o celular bloqueado ---------- */
const nuvemPronta = () => !!(CHAVE_PUB && window.DPSync && DPSync.configurado() && DPSync.logado() && pushLigado());
async function agendarNuvem(t) {
  if (!nuvemPronta()) { t.nuvem = false; return; }
  const linhas = planos(t).filter((a) => a.quando > Date.now() + 2000).map((a) => ({
    timer: t.id, quando: new Date(a.quando).toISOString(), titulo: a.titulo, corpo: a.corpo, tag: `forno-${t.id}-${a.tipo}`
  }));
  try {
    await DPSync.nuvem("DELETE", `?timer=eq.${t.id}&enviado_em=is.null`, null, { Prefer: "return=minimal" }, "avisos");
    if (linhas.length) await DPSync.nuvem("POST", "", linhas, { Prefer: "return=minimal" }, "avisos");
    t.nuvem = true;
  } catch (e) { console.warn("[forno] não agendou na nuvem:", e.message); t.nuvem = false; }
  guardar(); atualizar();
}
async function cancelarNuvem(id) {
  if (!nuvemPronta()) return;
  try { await DPSync.nuvem("DELETE", `?timer=eq.${id}&enviado_em=is.null`, null, { Prefer: "return=minimal" }, "avisos"); }
  catch (e) { console.warn("[forno] não cancelou na nuvem:", e.message); }
}
const b64 = (s) => { const p = "=".repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
const ehIphone = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const instalado = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

/** pede licença para avisar e inscreve este aparelho na nuvem. Devolve um texto para mostrar. */
async function ligarPush(silencioso) {
  if (ehIphone() && !instalado()) return "No iPhone, primeiro coloque o caderninho na Tela de Início (Compartilhar → Adicionar à Tela de Início) e abra por lá. Aí os avisos funcionam.";
  if (!("Notification" in window)) return "Este navegador não mostra notificações. Deixe o caderninho aberto que eu toco o alarme aqui mesmo.";
  const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (perm !== "granted") return "Os avisos estão bloqueados. Libere nos Ajustes do celular (Notificações → Doce Pedaço) e tente de novo.";
  if (!CHAVE_PUB || !("serviceWorker" in navigator) || !("PushManager" in window)) return "Avisos ligados com o app aberto. Para avisar com o celular bloqueado, este aparelho precisa de outro navegador.";
  if (!(window.DPSync && DPSync.configurado() && DPSync.logado())) return "Avisos ligados com o app aberto. Para avisar com o celular bloqueado, entre na sua conta (☁️ em Ajustes).";
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(CHAVE_PUB) });
    const j = sub.toJSON();
    await DPSync.nuvem("POST", "?on_conflict=endpoint", { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, aparelho: aparelho() },
      { Prefer: "resolution=merge-duplicates,return=minimal" }, "push_inscricoes");
    localStorage.setItem(K_PUSH, "1");
    for (const t of ativos) agendarNuvem(t);
    if (!silencioso) await testar();
    return "";
  } catch (e) {
    console.warn("[forno] push:", e);
    return "Não consegui ligar os avisos agora (" + esc(e.message || e) + "). Confira a internet e tente de novo.";
  }
}
function aparelho() {
  const u = navigator.userAgent;
  return /iphone/i.test(u) ? "iPhone" : /ipad/i.test(u) ? "iPad" : /android/i.test(u) ? "Android" : /mac/i.test(u) ? "Mac" : /windows/i.test(u) ? "Windows" : "outro";
}
/** manda um aviso de teste daqui a 10 segundos (dá tempo de bloquear o celular) */
async function testar() {
  if (!nuvemPronta()) { mostrarLocal("🔔 Teste de aviso", "Assim que eu aviso quando o forno terminar."); return false; }
  await DPSync.nuvem("POST", "", [{ timer: "teste", quando: new Date(Date.now() + 10000).toISOString(), titulo: "🔔 Avisos do forno ligados!", corpo: "É assim que eu vou te chamar quando a fornada estiver pronta 💗", tag: "forno-teste" }],
    { Prefer: "return=minimal" }, "avisos");
  return true;
}

/* ---------- avisos com o app aberto ---------- */
function mostrarLocal(titulo, corpo, tag) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const op = { body: corpo, icon: "assets/icon-192.png", badge: "assets/icon-192.png", tag: tag || "forno", renotify: true, data: { url: "./painel.html#forno" } };
  if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then((r) => r.showNotification(titulo, op)).catch(() => {});
  else try { new Notification(titulo, op); } catch { /* sem aviso */ }
}
function verificar() {
  const agora = Date.now(); let mudou = false;
  for (const t of ativos) {
    t.avisado = t.avisado || {};
    for (const a of planos(t)) {
      if (t.avisado[a.tipo] || a.quando > agora) continue;
      t.avisado[a.tipo] = true; mudou = true;
      const velho = agora - a.quando > 3 * 60000; // app ficou fechado: não faz barulho por aviso antigo
      if (velho && a.tipo !== "fim") continue;
      if (a.tipo === "fim") { abrirAlarme(t, !velho); }
      else if (a.tipo === "insistir") { if (!alarmeSom && !velho) somPronto(); }
      else { somAviso(); A() && A().toast(a.titulo); }
      // se a nuvem já avisa o celular, só repete o aviso do sistema quando o app está escondido
      if (!velho && (document.visibilityState !== "visible" || !t.nuvem)) mostrarLocal(a.titulo, a.corpo, `forno-${t.id}-${a.tipo}`);
    }
  }
  if (mudou) guardar();
}

/* ---------- alarme (tela cheia quando fica pronto) ---------- */
function abrirAlarme(t, comSom) {
  let el = $("#forno-alarme");
  if (!el) { el = document.createElement("div"); el.id = "forno-alarme"; el.setAttribute("role", "alertdialog"); document.body.append(el); }
  const prontos = ativos.filter((x) => x.fim <= Date.now());
  el.innerHTML = `<div class="forno-alarme-caixa">
    <div class="forno-alarme-ico">${esc(t.ico || "🔥")}</div>
    <span class="mao">ding! ding!</span>
    <h2>${prontos.length > 1 ? `${prontos.length} fornadas prontas!` : `${esc(t.nome)} pronto!`}</h2>
    <p>${prontos.length > 1 ? prontos.map((x) => esc(x.nome)).join(", ") : "Hora de tirar do forno 🧤"}</p>
    <div class="acoes">
      <button class="btn rosa grande" data-forno="tirar" data-id="${prontos.length > 1 ? "todos" : t.id}">Tirei do forno ✓</button>
      <button class="btn borda" data-forno="mais" data-id="${t.id}" data-min="2">+2 min</button>
      <button class="btn borda" data-forno="mais" data-id="${t.id}" data-min="5">+5 min</button>
    </div>
    <button class="link-silenciar" data-forno="silenciar">silenciar</button>
  </div>`;
  el.classList.add("aberto");
  if (comSom) tocarAlarme();
}
function fecharAlarme() { pararAlarme(); const el = $("#forno-alarme"); if (el) el.classList.remove("aberto"); }

/* ---------- ações ---------- */
function iniciar({ nome, min, qtd, ico }) {
  min = Math.round(Number(String(min).replace(",", ".")) * 2) / 2; // aceita meio minuto
  if (!nome || !(min > 0) || min > 600) return null;
  audio(); // destrava o som no iPhone (precisa de um toque)
  const agora = Date.now();
  const t = { id: uid(), nome: String(nome).trim().slice(0, 40), ico: ico || "🔥", qtd: String(qtd || "").trim().slice(0, 30), min, inicio: agora, fim: agora + min * 60000, avisado: {} };
  ativos.push(t); guardar();
  if (A()) A().toast(`🔥 ${t.nome}: ${fmtMin(min)}. Eu aviso!`);
  agendarNuvem(t); atualizar(true);
  if ("Notification" in window && Notification.permission === "default" && !pushLigado() && !sessionStorage.getItem("dp-forno-perguntou")) { sessionStorage.setItem("dp-forno-perguntou", "1"); setTimeout(() => perguntarAvisos(), 600); }
  return t;
}
function maisTempo(id, min) {
  const t = ativos.find((x) => x.id === id); if (!t) return;
  const agora = Date.now();
  t.fim = Math.max(t.fim, agora) + min * 60000; t.inicio = Math.min(t.inicio, agora);
  for (const a of planos(t)) if (a.quando > agora) t.avisado[a.tipo] = false;
  t.avisado.metade = true; // a metade já passou ou não importa mais
  guardar(); fecharAlarme(); agendarNuvem(t); atualizar(true);
  if (A()) A().toast(`+${min} min pro ${t.nome} ⏲️`);
}
function tirar(id) {
  const sai = id === "todos" ? ativos.filter((x) => x.fim <= Date.now()) : ativos.filter((x) => x.id === id);
  if (!sai.length) return;
  const s = S(); const d = dados();
  for (const t of sai) {
    cancelarNuvem(t.id);
    d.historico.unshift({ id: t.id, nome: t.nome, ico: t.ico, qtd: t.qtd, min: Math.round((Math.min(Date.now(), t.fim) - t.inicio) / 60000), inicio: new Date(t.inicio).toISOString(), saiu: new Date().toISOString() });
  }
  d.historico = d.historico.slice(0, 80);
  ativos = ativos.filter((x) => !sai.includes(x)); guardar();
  if (s) A().salvar();
  fecharAlarme(); atualizar(true);
  if (A()) { A().toast(sai.length > 1 ? `${sai.length} fornadas prontas! 💗` : `${sai[0].nome} fora do forno! 💗`); if (A().confete) A().confete(40); }
}
function cancelar(id) {
  const t = ativos.find((x) => x.id === id); if (!t) return;
  cancelarNuvem(id); ativos = ativos.filter((x) => x !== t); guardar(); fecharAlarme(); atualizar(true);
  if (A()) A().toast(`Timer do ${t.nome} cancelado`);
}

/* ---------- tela ---------- */
const fmtMin = (m) => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? z2(Math.round(m % 60)) : ""}` : `${String(m).replace(".", ",")} min`;
function fmtResta(ms) {
  const s = Math.ceil(Math.abs(ms) / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return (ms < 0 ? "+" : "") + (h ? `${h}:${z2(m)}:${z2(x)}` : `${z2(m)}:${z2(x)}`);
}
const R = 54, CIRC = 2 * Math.PI * R;
function cartaoTimer(t) {
  const resta = t.fim - Date.now(), pronto = resta <= 0;
  const prog = Math.min(1, Math.max(0, (Date.now() - t.inicio) / (t.fim - t.inicio)));
  return `<div class="card forno-timer ${pronto ? "pronto" : ""}" data-timer="${t.id}">
    <div class="forno-anel">
      <svg viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="${R}" class="trilho"/><circle cx="64" cy="64" r="${R}" class="barra-anel" stroke-dasharray="${CIRC.toFixed(1)}" stroke-dashoffset="${(CIRC * (1 - prog)).toFixed(1)}"/></svg>
      <div class="forno-anel-meio"><span class="forno-ico">${esc(t.ico || "🔥")}</span><b class="forno-resta" aria-live="off">${fmtResta(resta)}</b><small>${pronto ? "passou do tempo" : "faltam"}</small></div>
    </div>
    <div class="forno-info">
      <h3>${esc(t.nome)}${t.qtd ? ` <span class="muted small">· ${esc(t.qtd)}</span>` : ""}</h3>
      <p class="small muted">entrou às ${hora(t.inicio)} · ${pronto ? "<b style='color:var(--vermelho)'>já está pronto!</b>" : `sai às <b>${hora(t.fim)}</b>`}</p>
      <p class="small forno-nuvem">${t.nuvem ? "📱 aviso no celular agendado" : nuvemPronta() ? "☁️ agendando aviso…" : "🔔 aviso com o caderninho aberto"}</p>
      <div class="acoes">
        <button class="btn ${pronto ? "rosa" : "menta"}" data-forno="tirar" data-id="${t.id}">Tirei do forno ✓</button>
        <button class="btn mini claro" data-forno="mais" data-id="${t.id}" data-min="1">+1 min</button>
        <button class="btn mini claro" data-forno="mais" data-id="${t.id}" data-min="5">+5 min</button>
        <button class="btn mini borda" data-forno="cancelar" data-id="${t.id}">cancelar</button>
      </div>
    </div>
  </div>`;
}
function blocoAvisos() {
  const perm = "Notification" in window ? Notification.permission : "indisponivel";
  if (nuvemPronta() && perm === "granted")
    return `<div class="postit forno-ok"><span class="mao">avisos ligados ♡</span><p class="small" style="margin:4px 0 8px">Pode bloquear o celular: eu aviso na metade do tempo, 5 min antes e quando ficar pronto.</p><button class="btn mini claro" data-forno="testar">mandar um aviso de teste</button></div>`;
  const iphoneSemInstalar = ehIphone() && !instalado();
  return `<div class="postit forno-aviso"><span class="mao">${iphoneSemInstalar ? "falta 1 passo" : "liga os avisos!"}</span>
    <p class="small" style="margin:4px 0 8px">${iphoneSemInstalar
      ? "Para o iPhone te chamar com a tela bloqueada, o caderninho precisa estar na <b>Tela de Início</b>: toque em Compartilhar <b>⎋</b> → <b>Adicionar à Tela de Início</b>, abra pelo ícone e volte aqui."
      : "Assim o celular te chama mesmo bloqueado, com o caderninho fechado."}</p>
    ${iphoneSemInstalar ? "" : `<button class="btn mini rosa" data-forno="ligar">🔔 Ligar avisos no celular</button>`}
    <p class="small muted" id="forno-push-msg" style="margin:8px 0 0"></p></div>`;
}
function tela() {
  const d = dados();
  const hojeIso = A() ? A().hoje() : new Date().toISOString().slice(0, 10);
  const deHoje = d.historico.filter((h) => { const x = new Date(h.saiu); return `${x.getFullYear()}-${z2(x.getMonth() + 1)}-${z2(x.getDate())}` === hojeIso; });
  return `
  <div class="cabecalho"><div><span class="mao">de olho no forno</span><h1>Forno</h1>
    <p class="muted">Botou a forma no forno? Toca no doce e pode ir fazer outra coisa: eu te aviso.</p></div>
    <div class="acoes"><button class="btn borda" data-forno="receitas">${"⚙️"} Tempos</button></div></div>
  ${blocoAvisos()}
  <div id="forno-ativos">${ativos.length ? `<div class="forno-lista">${ativos.map(cartaoTimer).join("")}</div>` : ""}</div>
  <div class="card secao fita">
    <div class="card-titulo"><h2 id="forno-comecar">${ativos.length ? "Mais uma fornada?" : "Começar uma fornada"}</h2><span class="muted small">toca no doce</span></div>
    <div class="forno-receitas">
      ${d.receitas.map((r) => `<button class="forno-receita" data-forno="escolher" data-id="${esc(r.id)}"><span class="ico">${esc(r.ico || "🔥")}</span><b>${esc(r.nome)}</b><small>${fmtMin(r.min)}</small></button>`).join("")}
      <button class="forno-receita outro" data-forno="escolher" data-id=""><span class="ico">⏲️</span><b>Outro tempo</b><small>você escolhe</small></button>
    </div>
    <p class="small muted" style="margin:12px 0 0">Dá pra ter várias fornadas ao mesmo tempo. Os tempos você ajusta em <b>⚙️ Tempos</b>.</p>
  </div>
  <div class="card secao">
    <div class="card-titulo"><h2>Hoje no forno</h2><span class="tag st-confirmado sem-ponto">${deHoje.length} ${deHoje.length === 1 ? "fornada" : "fornadas"}</span></div>
    ${deHoje.length ? `<table class="itens-pedido">${deHoje.map((h) => `<tr><td>${esc(h.ico || "🔥")} <b>${esc(h.nome)}</b>${h.qtd ? ` <span class="muted small">· ${esc(h.qtd)}</span>` : ""}</td><td class="small muted">${hora(new Date(h.inicio).getTime())} → ${hora(new Date(h.saiu).getTime())}</td></tr>`).join("")}</table>`
      : `<p class="small muted" style="margin:0">Quando você marcar "Tirei do forno", a fornada aparece aqui. Assim você sabe tudo que já assou hoje.</p>`}
  </div>`;
}

function folhaComecar(r) {
  const nome = r ? r.nome : "", min = r ? r.min : "";
  A().abrirFolha(`<h2>${r ? `${esc(r.ico)} ${esc(r.nome)}` : "⏲️ Outro tempo"}</h2>
    <form id="forno-form">
      ${r ? `<input type="hidden" id="fo-nome" value="${esc(nome)}">` : `<div class="campo"><label for="fo-nome">O que vai pro forno?</label><input id="fo-nome" required maxlength="40" placeholder="ex.: brownie de Nutella"></div>`}
      <div class="campo"><label for="fo-min">Quantos minutos?</label>
        <div class="forno-min"><button type="button" class="btn borda" data-passo="-1" aria-label="menos 1 minuto">−</button><input id="fo-min" type="number" inputmode="decimal" min="0.5" max="600" step="0.5" required value="${esc(min)}"><button type="button" class="btn borda" data-passo="1" aria-label="mais 1 minuto">+</button></div></div>
      <div class="campo"><label for="fo-qtd">Quanto vai? <span class="muted small">(opcional)</span></label><input id="fo-qtd" maxlength="30" placeholder="ex.: 2 formas, 24 unidades"></div>
      <p class="small muted" style="margin:0 0 12px">Eu aviso na metade do tempo, 5 min antes e quando ficar pronto.</p>
      <div class="acoes"><button class="btn rosa grande" type="submit">🔥 Começar</button><button class="btn borda" type="button" data-acao="fechar">Voltar</button></div>
    </form>`);
  const f = $("#forno-form");
  f.querySelectorAll("[data-passo]").forEach((b) => { b.onclick = () => { const i = $("#fo-min"); i.value = Math.max(1, (Number(i.value) || 0) + Number(b.dataset.passo)); }; });
  f.onsubmit = (e) => {
    e.preventDefault();
    const dadosT = { nome: $("#fo-nome").value, min: $("#fo-min").value, qtd: $("#fo-qtd").value, ico: r ? r.ico : "⏲️" };
    A().fecharFolha();
    if (iniciar(dadosT) && location.hash !== "#forno") location.hash = "#forno";
  };
}
function folhaReceitas() {
  const d = dados();
  const linha = (r, i) => `<div class="forno-ed" data-i="${i}">
    <select aria-label="Ícone" data-campo="ico">${ICONES.map((x) => `<option ${x === r.ico ? "selected" : ""}>${x}</option>`).join("")}</select>
    <input data-campo="nome" value="${esc(r.nome)}" maxlength="40" aria-label="Nome">
    <input data-campo="min" type="number" inputmode="decimal" min="1" max="600" value="${esc(r.min)}" aria-label="Minutos"><span class="small muted">min</span>
    <button type="button" class="btn mini borda" data-tirar="${i}" aria-label="Tirar ${esc(r.nome)}">✕</button></div>`;
  A().abrirFolha(`<h2>⚙️ Tempos do forno</h2><p class="muted small">Cada forno é de um jeito: ajuste os minutos do seu.</p>
    <form id="forno-rec"><div id="forno-eds">${d.receitas.map(linha).join("")}</div>
    <button type="button" class="btn mini claro" id="forno-add" style="margin:6px 0 14px">+ outro doce</button>
    <div class="acoes"><button class="btn rosa" type="submit">Salvar</button><button class="btn borda" type="button" data-acao="fechar">Voltar</button></div></form>`);
  const lista = () => [...document.querySelectorAll("#forno-eds .forno-ed")].map((el) => ({
    id: d.receitas[el.dataset.i] ? d.receitas[el.dataset.i].id : uid(),
    ico: el.querySelector("[data-campo=ico]").value, nome: el.querySelector("[data-campo=nome]").value.trim(), min: Number(el.querySelector("[data-campo=min]").value) || 0 }));
  $("#forno-add").onclick = () => { d.receitas = lista(); d.receitas.push({ id: uid(), nome: "", min: 20, ico: "🔥" }); folhaReceitas(); const ins = document.querySelectorAll("#forno-eds [data-campo=nome]"); ins[ins.length - 1].focus(); };
  document.querySelectorAll("#forno-eds [data-tirar]").forEach((b) => { b.onclick = () => { d.receitas = lista(); d.receitas.splice(Number(b.dataset.tirar), 1); folhaReceitas(); }; });
  $("#forno-rec").onsubmit = (e) => {
    e.preventDefault();
    d.receitas = lista().filter((r) => r.nome && r.min > 0).map((r) => ({ ...r, min: Math.min(600, r.min) }));
    A().salvar(); A().fecharFolha(); A().render(); A().toast("Tempos salvos 💗");
  };
}
function perguntarAvisos() {
  if (!A() || $("#folha.aberta")) return;
  A().abrirFolha(`<h2>🔔 Quer que eu te chame?</h2>
    <p>Se você ligar os avisos, o celular te chama quando a fornada estiver na metade, quase pronta e pronta, mesmo com a tela bloqueada.</p>
    <div class="acoes" style="margin-top:14px"><button class="btn rosa" data-forno="ligar">Sim, ligar avisos</button><button class="btn borda" data-acao="fechar">Agora não</button></div>
    <p class="small muted" id="forno-push-msg" style="margin:10px 0 0"></p>`);
}

/* ---------- atualização a cada segundo ---------- */
function atualizar(redesenhar) {
  const naTela = (location.hash.slice(1).split("/")[0] || "") === "forno";
  if (naTela && redesenhar) {
    const box = $("#forno-ativos");
    if (box) box.innerHTML = ativos.length ? `<div class="forno-lista">${ativos.map(cartaoTimer).join("")}</div>` : "";
    const tit = $("#forno-comecar"); if (tit) tit.textContent = ativos.length ? "Mais uma fornada?" : "Começar uma fornada";
  }
  if (naTela) for (const t of ativos) {
    const el = document.querySelector(`[data-timer="${t.id}"]`); if (!el) continue;
    const resta = t.fim - Date.now();
    el.querySelector(".forno-resta").textContent = fmtResta(resta);
    const prog = Math.min(1, Math.max(0, (Date.now() - t.inicio) / (t.fim - t.inicio)));
    el.querySelector(".barra-anel").setAttribute("stroke-dashoffset", (CIRC * (1 - prog)).toFixed(1));
    if (resta <= 0 && !el.classList.contains("pronto")) { el.outerHTML = cartaoTimer(t); }
  }
  pilula(naTela);
  manterTela(naTela && ativos.length > 0);
  document.title = ativos.length ? `${fmtResta(Math.min(...ativos.map((t) => t.fim)) - Date.now())} · ${ativos.length > 1 ? "Forno" : ativos[0].nome}` : "Doce Pedaço · meu caderninho";
}
function pilula(naTela) {
  let p = $("#forno-pilula");
  if (!ativos.length || naTela || !S()) { if (p) p.remove(); return; }
  if (!p) { p = document.createElement("a"); p.id = "forno-pilula"; p.href = "#forno"; document.body.append(p); }
  const prox = ativos.slice().sort((a, b) => a.fim - b.fim)[0]; const resta = prox.fim - Date.now();
  p.className = resta <= 0 ? "pronto" : "";
  p.innerHTML = `<span>${esc(prox.ico || "🔥")}</span><b>${fmtResta(resta)}</b><small>${esc(prox.nome)}${ativos.length > 1 ? ` +${ativos.length - 1}` : ""}</small>`;
}

/* ---------- cliques ---------- */
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-forno]"); if (!b) return;
  const id = b.dataset.id, acao = b.dataset.forno;
  audio();
  if (acao === "escolher") { const r = dados().receitas.find((x) => x.id === id); folhaComecar(r || null); }
  else if (acao === "tirar") tirar(id);
  else if (acao === "mais") maisTempo(id, Number(b.dataset.min) || 1);
  else if (acao === "cancelar") cancelar(id);
  else if (acao === "silenciar") pararAlarme();
  else if (acao === "receitas") folhaReceitas();
  else if (acao === "testar") { b.disabled = true; const ok = await testar().catch(() => false); A().toast(ok ? "Aviso de teste em 10 s: pode bloquear o celular 🔔" : "Mandei um aviso aqui mesmo 🔔"); setTimeout(() => { b.disabled = false; }, 10000); }
  else if (acao === "ligar") {
    b.disabled = true; b.textContent = "ligando…";
    const msg = await ligarPush();
    if (!msg) { A().fecharFolha(); A().render(); A().toast("Avisos ligados! Vem um de teste em 10 s 🔔"); return; }
    b.disabled = false; b.textContent = "🔔 Tentar de novo";
    const m = $("#forno-push-msg"); if (m) m.innerHTML = msg; else A().toast(msg);
  }
});
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { verificar(); atualizar(true); } });
addEventListener("online", () => { for (const t of ativos) if (!t.nuvem) agendarNuvem(t); });
addEventListener("hashchange", () => setTimeout(() => atualizar(), 0));
if (navigator.serviceWorker) navigator.serviceWorker.addEventListener("message", (e) => { if (e.data && e.data.ir) location.hash = e.data.ir; });
setInterval(() => { if (!ativos.length) return pilula(false); verificar(); atualizar(); }, 1000);
setTimeout(() => {
  verificar(); atualizar();
  // reinscreve em silêncio (o navegador pode trocar a inscrição) e reagenda o que ficou sem nuvem
  if (pushLigado() && "Notification" in window && Notification.permission === "granted") ligarPush(true).then(() => {}, () => {});
}, 1500);

window.DPForno = {
  tela, iniciar, tirar, cancelar, maisTempo, ligarPush, testar,
  ativos: () => ativos.map((t) => ({ id: t.id, nome: t.nome, qtd: t.qtd, minutos: t.min, sai_as: hora(t.fim), falta: fmtResta(t.fim - Date.now()), pronto: t.fim <= Date.now() })),
  receitas: () => dados().receitas,
  montar() { atualizar(true); },
  avisosLigados: () => nuvemPronta()
};
})();
