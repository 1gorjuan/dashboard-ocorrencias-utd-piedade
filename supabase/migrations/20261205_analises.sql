alter table utd_piedade.eventos add column analisada boolean not null default false;
grant select(analisada) on utd_piedade.eventos to anon, authenticated;

create or replace function public.utd_piedade_dashboard() returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'analisadas',coalesce((select jsonb_agg(dados::jsonb->0) from utd_piedade.eventos where analisada),'[]'::jsonb),
 'rows',coalesce((select jsonb_agg(dados::jsonb) from utd_piedade.eventos),'[]'::jsonb),
 'imports',coalesce((select jsonb_agg(resumo::jsonb order by referencia desc) from utd_piedade.lotes),'[]'::jsonb),
 'changes',coalesce((select jsonb_agg(jsonb_build_array(l.referencia,r.antes::jsonb,r.depois::jsonb) order by l.referencia desc) from utd_piedade.revisoes r join utd_piedade.lotes l on l.id=r.lote),'[]'::jsonb));
$$;
