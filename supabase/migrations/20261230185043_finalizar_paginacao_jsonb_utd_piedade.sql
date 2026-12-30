-- A API paginada precisa estar em uso antes de desativar a assinatura sem parâmetros.
-- Faça uma cópia externa e valide a restauração antes desta etapa.
do $migracao$
declare
    eventos_antes jsonb;
    lotes_antes jsonb;
    revisoes_antes jsonb;
begin
    set local lock_timeout = '5s';
    lock table utd_piedade.eventos, utd_piedade.lotes, utd_piedade.revisoes in access exclusive mode;

    select jsonb_agg(jsonb_build_array(id, dados::jsonb, analisada) order by id)
        into eventos_antes from utd_piedade.eventos;
    select jsonb_agg(jsonb_build_array(id, mes, referencia, resumo::jsonb, encode(sha256(original),'hex')) order by id)
        into lotes_antes from utd_piedade.lotes;
    select jsonb_agg(jsonb_build_array(lote, id, antes::jsonb, depois::jsonb) order by lote, id)
        into revisoes_antes from utd_piedade.revisoes;

    drop function public.utd_piedade_dashboard();
    alter table utd_piedade.eventos alter column dados type jsonb using dados::jsonb;
    alter table utd_piedade.lotes alter column resumo type jsonb using resumo::jsonb;
    alter table utd_piedade.revisoes
        alter column antes type jsonb using antes::jsonb,
        alter column depois type jsonb using depois::jsonb,
        add constraint revisoes_lote_fk foreign key (lote) references utd_piedade.lotes(id);

    drop policy carga_eventos on utd_piedade.eventos;
    drop policy carga_lotes on utd_piedade.lotes;
    drop policy carga_revisoes on utd_piedade.revisoes;
    create policy carga_leitura on utd_piedade.eventos for select to utd_piedade_importador using (true);
    create policy carga_leitura on utd_piedade.lotes for select to utd_piedade_importador using (true);
    create policy carga_leitura on utd_piedade.revisoes for select to utd_piedade_importador using (true);
    create policy carga_insercao on utd_piedade.eventos for insert to utd_piedade_importador with check (true);
    create policy carga_insercao on utd_piedade.lotes for insert to utd_piedade_importador with check (true);
    create policy carga_insercao on utd_piedade.revisoes for insert to utd_piedade_importador with check (true);
    create policy carga_edicao on utd_piedade.eventos for update to utd_piedade_importador using (true) with check (true);

    if eventos_antes is distinct from (
        select jsonb_agg(jsonb_build_array(id, dados, analisada) order by id) from utd_piedade.eventos
    ) or lotes_antes is distinct from (
        select jsonb_agg(jsonb_build_array(id, mes, referencia, resumo, encode(sha256(original),'hex')) order by id)
        from utd_piedade.lotes
    ) or revisoes_antes is distinct from (
        select jsonb_agg(jsonb_build_array(lote, id, antes, depois) order by lote, id) from utd_piedade.revisoes
    ) then
        raise exception 'Falha de integridade após a conversão para JSONB.';
    end if;
    notify pgrst, 'reload schema';
end;
$migracao$;
