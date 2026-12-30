-- A versão sem argumentos continua disponível durante a troca de aplicação.
begin;
set local lock_timeout = '5s';

create index eventos_mes_id on utd_piedade.eventos (left(dados::jsonb->>7,7), id);
create index lotes_mes_referencia on utd_piedade.lotes (mes, referencia desc, id desc);
create index lotes_referencia on utd_piedade.lotes (referencia desc, id desc);

-- Os identificadores já fazem parte dos dados públicos. O conteúdo de original continua privado.
grant select (id) on utd_piedade.eventos, utd_piedade.revisoes to anon, authenticated;
grant select (mes) on utd_piedade.lotes to anon, authenticated;

create function public.utd_piedade_dashboard(p_mes text, p_pagina integer)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
    tamanho constant int := 500;
    inicio int;
begin
    if p_pagina is null or p_pagina not between 0 and 9999 then
        raise exception 'Página inválida' using errcode = '22023';
    end if;
    p_mes := nullif(p_mes,'todos');
    if p_mes = 'indice' then
        return (select jsonb_build_object('meses',coalesce(jsonb_agg(mes order by mes desc),'[]'))
                from (select distinct left(dados::jsonb->>7,7) as mes from utd_piedade.eventos) m);
    end if;
    if p_mes is not null and p_mes !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
        raise exception 'Competência inválida' using errcode = '22023';
    end if;
    inicio := p_pagina*tamanho;
    -- Uma linha de reserva em cada série evita contar todo o histórico a cada página.
    return (
        with eventos as (
            select id,dados::jsonb as dados,analisada from utd_piedade.eventos
            where p_mes is null or left(dados::jsonb->>7,7) = p_mes
            order by id limit tamanho+1 offset inicio
        ), lotes as (
            select id,referencia,resumo::jsonb as resumo from utd_piedade.lotes
            where p_mes is null or mes = p_mes
            order by referencia desc,id desc limit tamanho+1 offset inicio
        ), revisoes as (
            select l.referencia,r.lote,r.id,r.antes::jsonb as antes,r.depois::jsonb as depois
            from utd_piedade.lotes l join utd_piedade.revisoes r on l.id = r.lote
            where p_mes is null or l.mes = p_mes
            order by l.referencia desc,r.lote desc,r.id limit tamanho+1 offset inicio
        ), pagina_eventos as (select * from eventos order by id limit tamanho)
        select jsonb_build_object(
            'rows',coalesce((select jsonb_agg(dados order by id) from pagina_eventos),'[]'),
            'analisadas',coalesce((select jsonb_agg(id order by id) from pagina_eventos where analisada),'[]'),
            'imports',coalesce((select jsonb_agg(resumo order by referencia desc,id desc)
                from (select * from lotes order by referencia desc,id desc limit tamanho) l),'[]'),
            'changes',coalesce((select jsonb_agg(jsonb_build_array(referencia,antes,depois) order by referencia desc,lote desc,id)
                from (select * from revisoes order by referencia desc,lote desc,id limit tamanho) r),'[]'),
            'mais',exists(select from eventos offset tamanho) or exists(select from lotes offset tamanho)
                or exists(select from revisoes offset tamanho))
    );
end;
$$;
revoke all on function public.utd_piedade_dashboard(text,integer) from public;
grant execute on function public.utd_piedade_dashboard(text,integer) to anon, authenticated, utd_piedade_importador;

notify pgrst, 'reload schema';
commit;
