# Painel de ocorrências da UTD Piedade

[**Abrir o painel**](https://dashboard-ocorrencias-utd-piedade.vercel.app) · [Publicação e manutenção](PUBLICACAO.md) · [Licença MIT](LICENSE)

O painel acompanha as ocorrências da rede elétrica por mês e alimentador. Ele mostra a evolução do CHI, identifica equipamentos reincidentes e organiza a fila de análises. A consulta é pública. Na versão publicada, apenas os responsáveis com o código de acesso podem importar planilhas e atualizar análises.

## Como usar

Escolha a **competência** e, se necessário, um alimentador. Clique em um cartão para abrir a lista correspondente. Use `/` para pesquisar em todos os meses disponíveis.

| Seção | O que você encontra |
|---|---|
| [Visão geral](https://dashboard-ocorrencias-utd-piedade.vercel.app/#geral) | CHI total, comparação entre períodos, evolução diária e ranking por alimentador, causa ou equipamento. |
| [Ocorrências](https://dashboard-ocorrencias-utd-piedade.vercel.app/#ocorrencias) | Lista com busca, filtros, ordenação e histórico de cada registro. |
| [Reincidentes](https://dashboard-ocorrencias-utd-piedade.vercel.app/#reincidentes) | Equipamentos com mais de uma ocorrência no mesmo alimentador e mês, agrupados por subestação. |
| [Análises](https://dashboard-ocorrencias-utd-piedade.vercel.app/#analises) | Fila de trabalho, pendências e percentual de conclusão. A análise é obrigatória quando o **CHI é maior que 100**. |
| [Revisões](https://dashboard-ocorrencias-utd-piedade.vercel.app/#revisoes) | CHI anterior e atual. O saldo corresponde às reduções menos os aumentos, excluindo primeiras importações. |
| [Importações](https://dashboard-ocorrencias-utd-piedade.vercel.app/#importacoes) | Data de extração e quantidades de registros novos, alterados e inalterados por lote. |

### Por que os totais podem variar entre telas?

Uma extração feita em **21 de dezembro** confirma os dias completos até **20 de dezembro**. Se o arquivo já trouxer ocorrências do dia 21, elas aparecem nos gráficos e nas listas da competência, identificadas como **pós-corte**. Os cartões e a comparação usam o período confirmado. O contador lateral mostra as pendências da competência para o alimentador selecionado.

Quando a base inicial não tem lote, a cobertura é desconhecida. Um dia sem cobertura e sem registros fica sem medição no gráfico.

## Executar localmente

Requer **Python 3.11 ou superior**. O servidor local usa SQLite. Para manter a sessão isolada da produção, deixe `DATABASE_URL`, `SUPABASE_URL` e `VERCEL` ausentes do ambiente.

```sh
git clone https://github.com/1gorjuan/dashboard-ocorrencias-utd-piedade.git
cd dashboard-ocorrencias-utd-piedade
python -m venv .venv
```

Ative o ambiente virtual com `.\.venv\Scripts\Activate.ps1` no PowerShell ou `source .venv/bin/activate` no Linux e macOS. Em seguida, execute

```sh
python -m pip install --require-hashes -r requirements.txt
python serve.py
```

Acesse [127.0.0.1:8765](http://127.0.0.1:8765). O servidor cria `.painel.sqlite` no primeiro acesso. Se a base estiver vazia, importe uma planilha de teste. O front-end funciona sem compilação ou instalação do Node.js.

## Importar uma planilha DEC FEC

1. Clique em **Importar planilha** e selecione um arquivo `.xlsx` de até **4 MB** com uma única competência.
2. Confira a aba ativa. O cabeçalho deve estar nas primeiras dez linhas e conter cada coluna abaixo uma única vez, em qualquer ordem.
3. Informe a data real da extração. Em produção, preencha o código do responsável.
4. Confira o lote em **Importações** e consulte as alterações de CHI em **Revisões**.

```text
OC_ID | DEC_OC | DURAÇÃO | CHI | ALIMENTADOR | EQUIPAMENTO | TIPO | INÍCIO | CAUSA
```

Cada `OC_ID` deve ser único no arquivo e pertencer a uma única competência. O reenvio do mesmo arquivo com a mesma data retorna o resumo existente. Uma atualização preserva a situação da análise. A duração é exibida na unidade de origem, que o modelo não especifica.

## Arquitetura

| Componente | Responsabilidade |
|---|---|
| [public/](public/) | HTML, CSS, JavaScript em módulos, gráficos SVG e fonte Inter local. |
| [api/dashboard.py](api/dashboard.py) | API de leitura paginada, autenticação das gravações e importação transacional. |
| [api/_workbook.py](api/_workbook.py) | Validação de arquivos XLSX, cabeçalhos, datas e números com openpyxl e defusedxml. |
| [serve.py](serve.py) | Servidor local restrito ao endereço de loopback. |
| [supabase/migrations/](supabase/migrations/) | Estrutura do PostgreSQL, índices, permissões, políticas RLS e função de leitura. |

Em produção, a Vercel serve o painel e a API Python. No Supabase, as colunas `eventos.dados`, `lotes.resumo`, `revisoes.antes` e `revisoes.depois` usam **JSONB**. Os arquivos Excel originais permanecem em uma coluna binária sem acesso público. O SQLite local armazena o JSON como texto.

A consulta `GET /api/dashboard?mes=indice` lista as competências. Para consultar um mês, use `GET /api/dashboard?mes=2026-12&pagina=0` e avance enquanto `mais` for verdadeiro.

## Testes

Com o ambiente virtual ativo, execute os testes Python e JavaScript. Os testes de navegador usam Playwright e axe-core. Para a parte JavaScript, use Node.js 22.12 ou superior.

```sh
python -m pip install pytest
python -m pytest -q
npm ci
npm test
npx playwright install chromium firefox webkit
npm run test:e2e
```

Os testes usam dados sintéticos. O teste de integração PostgreSQL cria um banco descartável se `initdb` e `pg_ctl` estiverem disponíveis no `PATH`. Na ausência deles, o pytest sinaliza o teste como pulado.

## Publicação e recuperação

Consulte o [guia de publicação](PUBLICACAO.md) para configurar a Vercel e o Supabase, aplicar migrações e verificar as permissões. Antes de alterar a estrutura, faça uma cópia externa e teste a restauração em um banco isolado.

**Mantenha credenciais, planilhas, bancos locais e backups fora do repositório e do diretório público.**
