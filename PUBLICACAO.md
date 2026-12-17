# Dashboard ocorrencias utd piedade

A página inicial é pública. O navegador consulta a API Python na mesma origem. A API lê o Supabase pela função SQL `public.utd_piedade_dashboard()` com o papel anônimo. As permissões de coluna protegem o arquivo Excel original. A rota de importação exige o código do responsável e utiliza PostgreSQL no servidor.

## Preparação do banco

Aplique as migrações pendentes de `supabase/migrations/` em ordem de data pelo SQL Editor ou pelo fluxo de migrations do Supabase. Para a carga inicial, instale as dependências com `python -m pip install -r requirements.txt`, defina `DATABASE_URL` no ambiente e execute `python scripts/seed.py`. O carregamento preserva os registros existentes. O arquivo de carga inicial `api/base.json` é mantido fora do Git. O SQLite é usado para desenvolvimento local.

## Configuração na Vercel

Importe este diretório atualizado como projeto com preset Other e diretório de saída public. O front-end é estático e a Vercel empacota a função Python de api/dashboard.py. No projeto, configure as variáveis de Production antes do deploy.

| Variável | Configuração |
|---|---|
| SUPABASE_URL | URL HTTPS do projeto Supabase. |
| SUPABASE_PUBLISHABLE_KEY | Chave publicável do projeto para consultas com RLS. |
| DATABASE_URL | URI PostgreSQL do pooler do projeto, com TLS e senha codificada na URI. Crie um usuário de conexão dedicado com senha forte e atribua o papel utd_piedade_importador criado pela migração. Use um ambiente protegido para essa credencial. |
| IMPORT_TOKEN | Código aleatório e privado do responsável. É solicitado para importar planilhas e registrar análises e não é salvo no navegador. |

Escolha Production no deploy e permita acesso de visitantes ao domínio de produção em Deployment Protection. Alterações de variáveis exigem nova implantação. Em ambiente de preview, use uma base de teste separada se precisar validar escrita.

## Verificação

Aguarde o estado Ready. Abra o domínio de produção em janela anônima. Confira a página inicial, os filtros, o ranking e o detalhe da ocorrência. A rota /api/dashboard deve retornar JSON com rows, imports e changes. Na carga original, setembro tem 384 eventos, outubro 408 e novembro 337. A soma de CHI é 119.126. Um POST sem credencial deve retornar 403. Homologue uma revisão e seu reenvio em base de teste antes de enviar uma atualização real.

Para desenvolvimento local, instale as dependências e execute `python serve.py`. A aplicação atende em http://127.0.0.1:8765. Se o banco local estiver vazio e o arquivo `api/base.json` estiver ausente, use **Importar planilha** para carregar a primeira competência.
