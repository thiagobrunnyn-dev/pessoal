# Saúde das integrações

Administradores com acesso geral podem abrir `/configuracoes/saude`, também disponível no menu administrativo e em Configurações. A página usa somente `GET /api/integration-health`, revalida o acesso antes e depois da consulta e não aceita credenciais das integrações como uma sessão de administrador.

## O que cada sinal confirma

- **Ponte n8n:** resposta ao webhook privado de verificação, usando apenas `dry_run`. A consulta não retira mensagens das filas nem dispara entregas.
- **WhatsApp:** estado confirmado pela ponte, separado da disponibilidade do n8n. Uma sessão desconectada exige intervenção no aparelho; o painel não tenta reconectá-la.
- **Últimos ciclos:** horários dos POSTs autenticados recebidos pelas seis rotas do Mobiliza. Um ciclo OK pode ser uma consulta de fila vazia; ele não comprova entrega de mensagem. Consultar o painel ou o GET de prontidão não atualiza esses horários.
- **Último resultado confirmado:** data já registrada na própria fila para um envio, análise ou tarefa concluída.
- **Falhas recentes:** metadados permitidos do monitoramento, sem texto de mensagens, contatos, credenciais ou respostas brutas de provedores.

`Sem histórico` significa que não há data registrada. `Sem confirmação` significa que uma fonte não pôde ser consultada ou não oferece precisão suficiente. Zero é mostrado somente quando uma contagem foi confirmada. A nova telemetria não preenche retroativamente ciclos anteriores à sua implantação.

As filas D1 de grupos, avisos e análise são lidas diretamente, com o proprietário verificado no servidor. As filas históricas Omie, lavanderia e convites usam a função `public.mobiliza_integration_health(text)` em `db/integration-health-rpc.sql`, sempre com `LEGACY_AUTOMATION_OWNER_ID` do ambiente privado. A função é `STABLE`, `SECURITY INVOKER`, com caminho de busca fixo e execução restrita a `service_role`; retorna apenas agregados. Não é uma API genérica de tabelas ou SQL.

Nas filas históricas, a métrica de falhas em 24 horas considera pendências atuais com data de conclusão/atualização recente. Não representa todas as transições passadas. Quando a data de uma falha não está disponível, o resultado fica sem confirmação. Contagens de revisão financeira são independentes do total de tarefas Omie e não devem ser somadas a ele. A consulta não calcula rateios ou altera valores.

## Persistência e atualização

A migração D1 0054 adiciona somente `integration_health_cycles`, com uma linha por proprietário e rota. Guarda datas e o status HTTP; não guarda cabeçalhos, payloads ou mensagens de erro. O registro é monotônico e não impede o processamento quando a telemetria está indisponível. Os dados de negócio existentes não são reclassificados.

A tela atualiza a cada 60 segundos enquanto estiver visível, com uma consulta por vez. Ao ocultar a aba, a consulta e o temporizador são cancelados. Erros de sessão interrompem a atualização automática. Não existem ações de enviar, repetir tarefa, conciliar compra ou reconectar serviços nessa tela.

## Busca de solicitações

A lista de solicitações envia o filtro `search` ao servidor, com até 160 caracteres. A busca alcança nome, protocolo, local, endereço e responsável antes da paginação de 100 resultados. Mantém os filtros de tipo, situação, responsável e escopo autorizado; o cursor continua por data e identificador. Símbolos digitados não se tornam comandos ou curingas SQL. A interface aguarda 300 ms de digitação e descarta respostas de buscas anteriores.

## Verificação

Os testes usam dados sintéticos apenas em SQLite e PostgreSQL isolados. Configure `PGLITE_MODULE` para executar `tests/integration-health-sql.cjs`; sem esse módulo, o teste informa explicitamente `SKIP`. A verificação de publicação deve incluir os testes SQL, os testes da Central e da busca, TypeScript e build.
