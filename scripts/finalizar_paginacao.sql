-- Etapa opcional após a janela de reversão. Exige backup e janela de manutenção.
begin;
set local lock_timeout = '5s';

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

notify pgrst, 'reload schema';
commit;
