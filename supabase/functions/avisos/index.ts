// Doce Pedaço — avisos do forno (Supabase Edge Function, Deno)
// O agendador do banco (pg_cron) chama esta função quando tem aviso vencendo.
// Ela pega os avisos da hora, marca como enviados e manda a notificação para os aparelhos da dona.
// Não recebe dados de fora: só trabalha com o que já está agendado no banco (chamar à toa não faz mal).
//
// Publicar:  npx supabase functions deploy avisos --no-verify-jwt
// Segredo:   VAPID_PRIVADA (a chave privada das notificações; nunca no código)
import { enviar, type Inscricao } from "./webpush.ts";

const URL_BASE = Deno.env.get("SUPABASE_URL")!;
const SERVICO = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VAPID = {
  publica: "BNen8fLYXEiUF1KD8thxJUFqx1QkCVV_CMtFS12a8-MaD1cSiCXX5KoZF-sTwK_xiW0jvpsmM20te5IQ0XMl5c8",
  privada: Deno.env.get("VAPID_PRIVADA") ?? "",
  assunto: "https://toobyq.github.io/doce-pedaco/",
};
const H = { apikey: SERVICO, Authorization: `Bearer ${SERVICO}`, "Content-Type": "application/json" };

async function banco(metodo: string, caminho: string, corpo?: unknown, prefer = "return=representation") {
  const r = await fetch(`${URL_BASE}/rest/v1/${caminho}`, { method: metodo, headers: { ...H, Prefer: prefer }, body: corpo ? JSON.stringify(corpo) : undefined });
  if (!r.ok) throw new Error(`banco ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const t = await r.text(); return t ? JSON.parse(t) : [];
}

type Aviso = { id: string; dono: string; titulo: string; corpo: string; tag: string | null; quando: string };

Deno.serve(async () => {
  try { return await rodar(); } catch (e) {
    console.error("[avisos] erro:", String(e));
    return new Response("erro: " + String(e).slice(0, 300), { status: 500 });
  }
});

async function rodar() {
  if (!VAPID.privada) return new Response("falta o segredo VAPID_PRIVADA", { status: 500 });
  const agora = new Date();
  const limite = new Date(agora.getTime() + 10_000).toISOString(); // até 10 s adiantado
  // um UPDATE só: marca e devolve (se duas chamadas chegarem juntas, cada aviso sai uma vez)
  const avisos: Aviso[] = await banco("PATCH", `avisos?enviado_em=is.null&quando=lte.${encodeURIComponent(limite)}&select=id,dono,titulo,corpo,tag,quando`, { enviado_em: agora.toISOString() });
  let enviados = 0;
  if (avisos.length) {
    const donos = [...new Set(avisos.map((a) => a.dono))];
    const insc: (Inscricao & { id: string; dono: string })[] = await banco("GET", `push_inscricoes?dono=in.(${donos.join(",")})&select=id,dono,endpoint,p256dh,auth`);
    const mortas = new Set<string>();
    await Promise.all(avisos.flatMap((a) => {
      // aviso muito velho (nuvem fora do ar) não vale mais a pena mandar
      if (agora.getTime() - new Date(a.quando).getTime() > 15 * 60_000) return [];
      return insc.filter((i) => i.dono === a.dono).map(async (i) => {
        try {
          const st = await enviar(i, { titulo: a.titulo, corpo: a.corpo, tag: a.tag, url: "./painel.html#forno" }, VAPID);
          if (st === 404 || st === 410) mortas.add(i.id); else if (st < 300) enviados++;
        } catch (e) { console.error("[avisos] falha ao enviar:", String(e)); }
      });
    }));
    if (mortas.size) await banco("DELETE", `push_inscricoes?id=in.(${[...mortas].join(",")})`, undefined, "return=minimal");
  }
  // faxina: avisos enviados há mais de 2 dias
  if (Math.random() < 0.05) await banco("DELETE", `avisos?enviado_em=lt.${encodeURIComponent(new Date(agora.getTime() - 2 * 864e5).toISOString())}`, undefined, "return=minimal").catch(() => {});
  return new Response(JSON.stringify({ avisos: avisos.length, enviados }), { headers: { "Content-Type": "application/json" } });
}
