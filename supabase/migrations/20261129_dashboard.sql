create schema if not exists utd_piedade;
create table if not exists utd_piedade.eventos (id text primary key, dados text not null);
create table if not exists utd_piedade.lotes (id text primary key, mes text, referencia text, resumo text, original bytea);
create table if not exists utd_piedade.revisoes (lote text, id text, antes text, depois text, primary key(lote,id));
alter table utd_piedade.eventos enable row level security;
alter table utd_piedade.lotes enable row level security;
alter table utd_piedade.revisoes enable row level security;
revoke all on schema utd_piedade from public, anon, authenticated;
revoke all on all tables in schema utd_piedade from public, anon, authenticated;
grant usage on schema utd_piedade to anon, authenticated;
grant select(dados) on utd_piedade.eventos to anon, authenticated;
grant select(id, referencia, resumo) on utd_piedade.lotes to anon, authenticated;
grant select(lote, antes, depois) on utd_piedade.revisoes to anon, authenticated;
create policy painel_leitura on utd_piedade.eventos for select to anon, authenticated using(true);
create policy painel_leitura on utd_piedade.lotes for select to anon, authenticated using(true);
create policy painel_leitura on utd_piedade.revisoes for select to anon, authenticated using(true);
create function public.utd_piedade_dashboard() returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'rows',coalesce((select jsonb_agg(dados::jsonb) from utd_piedade.eventos),'[]'::jsonb),
 'imports',coalesce((select jsonb_agg(resumo::jsonb order by referencia desc) from utd_piedade.lotes),'[]'::jsonb),
 'changes',coalesce((select jsonb_agg(jsonb_build_array(l.referencia,r.antes::jsonb,r.depois::jsonb) order by l.referencia desc) from utd_piedade.revisoes r join utd_piedade.lotes l on l.id=r.lote),'[]'::jsonb));
$$;
revoke all on function public.utd_piedade_dashboard() from public;
grant execute on function public.utd_piedade_dashboard() to anon, authenticated;

-- Papel de aplicação restrito. A senha do usuário de conexão é provisionada fora da migração.
create role utd_piedade_importador nologin;
grant usage on schema utd_piedade to utd_piedade_importador;
grant select, insert, update on utd_piedade.eventos to utd_piedade_importador;
grant select, insert on utd_piedade.lotes, utd_piedade.revisoes to utd_piedade_importador;
create policy carga_eventos on utd_piedade.eventos for all to utd_piedade_importador using(true) with check(true);
create policy carga_lotes on utd_piedade.lotes for all to utd_piedade_importador using(true) with check(true);
create policy carga_revisoes on utd_piedade.revisoes for all to utd_piedade_importador using(true) with check(true);
