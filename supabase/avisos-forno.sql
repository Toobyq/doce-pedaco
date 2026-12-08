-- Doce Pedaço — avisos do forno no celular (Web Push)
-- Rodar UMA vez no banco (SQL Editor do Supabase ou `supabase db query --remote=... -f`).
-- Pode rodar de novo sem estragar nada.

-- aparelhos que recebem os avisos (cada celular/computador onde ela ligou os avisos)
create table if not exists public.push_inscricoes (
  id uuid primary key default gen_random_uuid(),
  dono uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  aparelho text,
  criado_em timestamptz not null default now()
);
alter table public.push_inscricoes enable row level security;
drop policy if exists "dona cuida dos aparelhos" on public.push_inscricoes;
create policy "dona cuida dos aparelhos" on public.push_inscricoes for all to authenticated
  using (dono = auth.uid()) with check (dono = auth.uid());

-- avisos agendados (metade do tempo, 5 min antes, pronto...)
create table if not exists public.avisos (
  id uuid primary key default gen_random_uuid(),
  dono uuid not null default auth.uid() references auth.users on delete cascade,
  timer text not null,
  quando timestamptz not null,
  titulo text not null check (length(titulo) <= 120),
  corpo text not null default '' check (length(corpo) <= 300),
  tag text,
  enviado_em timestamptz,
  criado_em timestamptz not null default now()
);
create index if not exists avisos_pendentes on public.avisos (quando) where enviado_em is null;
alter table public.avisos enable row level security;
drop policy if exists "dona cuida dos avisos" on public.avisos;
create policy "dona cuida dos avisos" on public.avisos for all to authenticated
  using (dono = auth.uid()) with check (dono = auth.uid());

-- permissões (projetos novos do Supabase não liberam sozinhos as tabelas criadas por SQL)
grant select, insert, update, delete on public.push_inscricoes, public.avisos to authenticated, service_role;

-- agendador: a cada 15 s olha se tem aviso vencendo; só chama a função quando tem
create extension if not exists pg_net;
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname in ('doce-avisos', 'doce-limpar-cron');
select cron.schedule('doce-avisos', '15 seconds', $$
  select net.http_post(
    url := 'https://gayobhqqgcxzkapuqyga.supabase.co/functions/v1/avisos',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 15000)
  where exists (select 1 from public.avisos where enviado_em is null and quando <= now() + interval '10 seconds');
$$);
-- o histórico do agendador cresce rápido: guarda só 1 dia
select cron.schedule('doce-limpar-cron', '17 4 * * *', $$
  delete from cron.job_run_details where end_time < now() - interval '1 day';
$$);
