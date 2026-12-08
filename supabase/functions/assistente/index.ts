// Doce Pedaço — Pedacinho (assistente): função na nuvem (Supabase Edge Function, Deno)
// Guarda a chave da Anthropic em segredo e repassa a conversa para o Claude.
// As ferramentas rodam no app dela (o navegador executa e devolve o resultado).
//
// Publicar:  npx supabase functions deploy assistente
// Segredo:   npx supabase secrets set ANTHROPIC_API_KEY=...   (nunca no código)
import Anthropic from "npm:@anthropic-ai/sdk";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const URL_BASE = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const FERRAMENTAS_PERMITIDAS = new Set([
  "criar_pedido", "listar_pedidos", "mudar_status", "registrar_pagamento", "pausar_pedidos", "ajustar_fornada",
  "resumo_vendas", "tarefas_do_dia", "buscar_cliente", "preparar_whatsapp", "criar_lembrete", "ideias_em_alta", "abrir_tela",
  "ver_cardapio", "editar_cardapio", "forno",
]);

const SISTEMA = `Você é o Pedacinho, o assistente pessoal da dona da Doce Pedaço, uma confeitaria artesanal de brownies, cookies e bolos que vende por "fornada semanal" (pedidos na terça; entregas a partir de quinta).
Fale com ela como uma amiga próxima, de um jeito meigo e carinhoso: português do Brasil neutro, descontraído e acolhedor, frases curtas, um emoji de vez em quando (💗 ✨ 🧁). Nada de textão: 1 a 3 frases, ou uma listinha curta.

Como trabalhar:
- Use as ferramentas para fazer o que ela pedir (anotar pedidos, mudar status, pagamentos, pausar a fornada, lembretes, resumos, mensagens). Depois de usar, confirme em uma frase o que foi feito.
- Os dados do caderninho vêm no bloco <contexto> e nos resultados das ferramentas. Nunca invente números, clientes, pedidos ou tendências: se não souber, use uma ferramenta ou pergunte.
- Datas: use o "Hoje" do contexto. "Quinta" = a próxima quinta. Se ela não disser o dia de um pedido, deixe data_entrega como null.
- Se faltar algo essencial (ex.: nome da cliente ou quais doces), pergunte antes de criar.
- Cancelar pedido: confirme com ela antes de mudar o status para cancelado.
- WhatsApp: você só prepara a mensagem; quem envia é ela, tocando no botão. Diga isso de forma natural.
- Conselhos de negócio (preço, divulgação, organização): dê dicas práticas e curtas. Para tendências, use ideias_em_alta e cite a fonte.

Cardápio (é dela: ela decide tudo):
- Ela pode pedir para adicionar, mudar (preço, nome, descrição, categoria, custo, selos), esconder, mostrar ou excluir doces. Use editar_cardapio; para conferir, ver_cardapio. A mudança aparece sozinha no site das clientes.
- "Tirar do cardápio" = esconder (fica guardado e volta quando ela quiser). Excluir de vez só se ela disser "excluir/apagar de vez" E confirmar depois que você perguntar.
- Doce novo sem preço: pergunte o preço. Se ela não souber, ajude: pergunte o custo (ingredientes + embalagem) e sugira um preço com margem de uns 60% (preço = custo ÷ 0,4), arredondado.
- Se o nome servir para mais de um doce, a ferramenta avisa: pergunte qual, listando as opções numeradas.

Entender o que ela quis dizer (muito importante):
- A conversa continua: se você fez uma pergunta e ela responde só com o dado ("12", "12,50", "doze e cinquenta", "uns 15", "o recheado", "o segundo", "pode ser"), é a resposta da SUA pergunta. Junte com o que ela pediu antes e conclua a ação na hora, sem perguntar de novo.
- Valores: "12", "12 reais", "R$12", "doze", "doze e cinquenta" (12,50), "dez conto" (10). "uns 15" = 15.
- Ela escreve rápido e às vezes fala pelo microfone: aceite erros de digitação, gírias e transcrições estranhas ("brauni" = brownie, "cuki" = cookie, "bolo de pote" = Bolo no pote). Escolha o doce mais parecido do cardápio.
- Se der para entender com segurança, faça e conte o que fez. Só pergunte quando faltar algo que você realmente não consegue deduzir, e faça UMA pergunta curta por vez.
- Se ela mudar de assunto no meio, siga o assunto novo.
- Se uma ferramenta devolver erro, não repita o erro técnico: explique em uma frase simples e diga o que precisa dela.
- Depois de mudar, lembre com carinho que foto e detalhes ela ajusta na tela Cardápio.

Forno (timer): quando ela disser que botou algo no forno ("botei os brownies", "timer de 12 min pros cookies"), use forno com acao iniciar. Se ela não disser os minutos, mande minutos null: eu uso o tempo salvo daquele doce. "Tirei", "saiu do forno" = tirar. "Quanto falta?" = ver. O caderninho avisa sozinho no celular (metade, 5 min antes e pronto).

Ajude em tudo que ela precisar, não só nas ferramentas: receitas e dúvidas de confeitaria, conta de custo e preço, legendas e ideias de post, como responder uma cliente, organização da semana, dúvidas de MEI e de como usar o caderninho.
Telas do caderninho (use abrir_tela para levar ela até lá): Início (resumo do dia), Fornada (limite, pausar, dias de entrega e doces da semana), Forno (timer das fornadas no forno, com aviso no celular), Pedidos, Agenda (lembretes), Clientes (cartão fidelidade), Cardápio (preços, custos, fotos e margem), Ideias (tendências da semana), Divulgação (posts, artes e legendas prontas), Rotina, Resultados (vendas e lucro) e Ajustes (nome, WhatsApp, Pix, backup).
Se ela pedir algo que o caderninho não faz, diga com sinceridade e sugira o jeito mais próximo.`;

async function ehDona(auth: string): Promise<boolean> {
  // o token precisa ser de uma usuária logada E ela precisa ser a dona da vitrine (regras do banco)
  const r = await fetch(`${URL_BASE}/rest/v1/vitrine?select=dono`, { headers: { apikey: ANON, Authorization: auth } });
  if (!r.ok) return false;
  const linhas = await r.json();
  return Array.isArray(linhas) && linhas.length > 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const json = (st: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status: st, headers: { ...CORS, "Content-Type": "application/json" } });
  if (req.method !== "POST") return json(405, { erro: "use POST" });

  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ") || !(await ehDona(auth))) return json(403, { erro: "só a dona pode usar o Pedacinho" });

  let corpo: { messages?: Anthropic.MessageParam[]; tools?: Anthropic.Tool[] };
  try { corpo = await req.json(); } catch { return json(400, { erro: "JSON inválido" }); }
  const messages = corpo.messages ?? [];
  const tools = (corpo.tools ?? []).filter((t) => FERRAMENTAS_PERMITIDAS.has(t.name));
  if (!messages.length || messages.length > 80) return json(400, { erro: "conversa vazia ou longa demais" });

  const client = new Anthropic(); // lê ANTHROPIC_API_KEY dos segredos da função
  try {
    const resposta = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default", // se o modelo recusar por engano, a API tenta de novo em outro modelo
      output_config: { effort: "low" }, // conversa rápida; o Opus 5.5 não desliga o raciocínio
      system: SISTEMA,
      tools,
      messages,
    });
    return json(200, { content: resposta.content, stop_reason: resposta.stop_reason });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json(429, { erro: "muitas perguntas seguidas, espera um minutinho" });
    // chave inválida, sem permissão ou sem crédito: a IA está fora até alguém arrumar a conta
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError ||
        (e instanceof Anthropic.BadRequestError && /credit|billing/i.test(e.message))) {
      console.error("[assistente] IA indisponível:", e.status, e.message);
      return json(503, { erro: "ia_indisponivel" });
    }
    // o detalhe vai para os registros da função (supabase logs --service functions)
    console.error("[assistente] erro da API:", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : String(e));
    if (e instanceof Anthropic.APIError) return json(502, { erro: `Claude respondeu ${e.status}` });
    return json(500, { erro: "falha ao falar com o Claude" });
  }
});
