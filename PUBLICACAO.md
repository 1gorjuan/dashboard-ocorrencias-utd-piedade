# Dashboard de ocorrências da UTD Piedade

O painel é público. O navegador consulta a API Python na mesma origem. Para leitura, a API chama a função SQL `public.utd_piedade_dashboard(p_mes, p_pagina)` pelo Supabase com o papel anônimo. A função respeita RLS e os privilégios de coluna. A leitura pública não inclui a planilha original. Em ambiente gerenciado, importar e salvar análises exige o código do responsável e acesso ao PostgreSQL pelo servidor.

## Desenvolvimento local

Use Python 3.11 ou superior em um ambiente virtual. Para trabalhar com SQLite, deixe `VERCEL`, `SUPABASE_URL` e `DATABASE_URL` ausentes do processo.

```sh
python -m pip install --require-hashes -r requirements.txt
python serve.py
```

Abra http://127.0.0.1:8765. O servidor aceita escritas apenas da própria origem local, inclusive a porta. O banco fica em `.painel.sqlite`. A carga inicial opcional é lida de `api/base.json` em UTF-8 quando o banco local está vazio. Sem esse arquivo, escolha **Importar planilha**.

Os arquivos DEC FEC precisam de uma única competência, cabeçalho nas primeiras dez linhas e identificadores únicos. O limite é de 4 MB por arquivo, 32 MB descompactados, 8 MB de strings compartilhadas, 256 entradas internas e razão de compressão de até 200 para 1 por entrada. A referência tem formato `AAAA-MM-DD` e pode ir até amanhã em UTC−3. Horários com fuso são convertidos para UTC−3. O painel mantém a duração na unidade de origem, que o modelo não especifica.

A cobertura confirmada termina na véspera da extração, limitada ao fim da competência. Quando há corte confirmado, os cartões usam esse período. Os gráficos, as listas sem filtro de período e o contador lateral incluem os registros disponíveis após o corte. O contador respeita o alimentador e permanece estável ao abrir um cartão. Dias sem cobertura e sem registros ficam sem medição.

## Testes

As suítes criam dados sintéticos. A API dos testes e o servidor do Playwright usam pastas temporárias. O teste PostgreSQL cria um cluster descartável em loopback e não usa a conexão configurada no ambiente.

```sh
python -m pip install pytest
python -m pytest -q
npm ci
npm test
npx playwright install chromium firefox webkit
npm run test:e2e
```

- Para incluir PostgreSQL, disponibilize `initdb` e `pg_ctl` no `PATH` e execute com uma conta que possa iniciar um cluster local. Sem esses executáveis, o teste indica que foi pulado.
- Use Node.js 22.12 ou superior para os testes de navegador. O Playwright inicia o Python do `PATH` ou o definido pela variável `PYTHON`. Para usar o Edge instalado, defina `PW_CHANNEL=msedge` no ambiente. É possível executar só o projeto Chromium com `npm run test:e2e -- --project=chromium`.
- As verificações de layout cobrem 1920×1080, 1366×768, 1280×800, 768×1024, 390×844 e 360×800. As capturas de Chromium e Firefox ficam em `test-results/`. A captura no WebKit foi omitida porque o Playwright injeta estilos bloqueados pela CSP. As asserções de layout e interação também rodam no WebKit.
- Para atualizar dependências Python, revise `requirements.in` e gere o arquivo de versões e hashes com `uv pip compile requirements.in --python-version 3.11 --universal --generate-hashes --no-header --output-file requirements.txt`. Execute os testes depois da atualização.

## Preparação do banco

Aplique apenas as migrações pendentes de `supabase/migrations/` em ordem de data, primeiro em homologação. A migração `20261230184027_paginacao_utd_piedade.sql` adiciona índices e a função paginada com dois argumentos. Em uma atualização do modelo antigo, valide a API paginada antes de prosseguir para JSONB.

**Migração para JSONB.** A [migração de conversão](supabase/migrations/20261230185043_finalizar_paginacao_jsonb_utd_piedade.sql) foi aplicada em produção em 30/12/2026. Ela converte quatro colunas, vincula as revisões aos lotes, restringe as políticas do importador e remove a função sem argumentos. A API em uso deve enviar `p_mes` e `p_pagina`. Para uma consulta sem filtro de competência, use `p_mes='todos'`. Não reinstale a versão antiga da API sobre esse esquema.

### Backup e recuperação

Antes de migrar uma base existente, reserve uma janela de manutenção. A conversão bloqueia as três tabelas enquanto verifica os registros e regrava as colunas. Faça uma cópia externa do esquema `utd_piedade`, dos dados, das funções públicas do painel e das permissões. Inclua os bytes de `lotes.original`. A API pública não fornece esses arquivos.

1. Proteja o backup, registre o hash SHA-256 e restaure a cópia em um banco isolado. Preserve o papel do importador sem copiar senhas.
2. Verifique a quantidade de ocorrências, análises, revisões e lotes, a soma do CHI e os anexos. Confira se o JSON é válido e se toda revisão tem lote correspondente.
3. Antes da conversão, confirme que a base não mudou desde o backup. A migração compara os registros e os hashes dos anexos dentro da transação e interrompe a operação se encontrar divergências.
4. Após a conversão, confira os totais de todas as páginas e a restrição de leitura dos anexos com o papel anônimo. Teste gravações somente em ambiente isolado.

Em caso de recuperação, restaure em um banco vazio separado. Confira as operações posteriores ao backup e a compatibilidade da API antes de redirecionar a aplicação. Mantenha o banco ativo intacto durante a conferência.

Para a carga inicial opcional, defina `DATABASE_URL` somente no processo de carga e execute `python scripts/seed.py`. O script preserva IDs existentes. Não inclua o arquivo de carga, bancos locais, planilhas ou credenciais no repositório ou no pacote publicado.

## Configuração na Vercel

Use o preset Other e o diretório de saída `public`. O front-end é estático e a função Python fica em `api/dashboard.py`. Use uma base de teste separada em Preview.

| Variável | Configuração |
|---|---|
| SUPABASE_URL | Origem HTTPS do projeto Supabase, sem caminho, parâmetros ou credenciais. |
| SUPABASE_PUBLISHABLE_KEY | Chave publicável do projeto para consultas com RLS. |
| DATABASE_URL | URI PostgreSQL do pooler com TLS e senha codificada. Use uma conta dedicada com o papel `utd_piedade_importador`. |
| IMPORT_TOKEN | Código aleatório e privado do responsável, mantido em segredo no servidor. O painel não o persiste no navegador. |

Para rotacionar o código, gere um novo valor em um gerenciador de segredos, atualize `IMPORT_TOKEN` no ambiente correto e publique a nova configuração. Valide em homologação que o código antigo recebe 403 e o novo permite gravar uma análise de teste. Restrinja o acesso a implantações antigas que ainda aceitem a credencial anterior.

## Contrato e verificação

- `GET /api/dashboard?mes=indice` devolve `meses` em ordem decrescente e `managed`. O painel busca a competência atual, o mês anterior e o mesmo mês do ano anterior quando presentes. A busca global completa o histórico sob demanda.
- `GET /api/dashboard?mes=2024-12&pagina=0` devolve até 500 itens por coleção em `rows`, `imports` e `changes`. Os IDs de `analisadas` pertencem às ocorrências da página. Enquanto `mais` for verdadeiro, avance a página a partir de zero. Sem `mes`, o mesmo limite vale para toda a base. Em bases com múltiplas páginas, faça a conferência fora de uma carga concorrente.
- `POST /api/dashboard?acao=analise` recebe JSON. `POST /api/dashboard?ref=AAAA-MM-DD` recebe os bytes do XLSX. No ambiente gerenciado ambas as operações usam autenticação Bearer. Homologue reenvio, revisão de CHI e preservação do status com dados sintéticos.
- A API solicita até 15 segundos de cache na CDN para leituras públicas completas. As escritas, erros e leituras após importação usam `no-store`. O limite em memória de 120 leituras por minuto por cliente e instância é local à função. Para proteção distribuída, configure regras de tráfego na borda e considere também os acessos diretos à RPC do Supabase.
- Valide em homologação os cabeçalhos de cache e de segurança, incluindo CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` e `Permissions-Policy`. A CSP permite o mapa de módulos pelo hash do conteúdo e atributos de estilo calculados nos gráficos. Ao mudar o mapa, atualize o hash em `vercel.json` e `api/dashboard.py`. Os testes conferem os dois.
- Confira filtros, ranking, pós-corte e detalhes em uma janela anônima. Compare os totais de cada competência com os do backup mais recente, usando o mesmo período de cobertura.
