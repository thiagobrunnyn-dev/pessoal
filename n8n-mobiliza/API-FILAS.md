# API e filas do n8n

As seis rotas aceitam apenas a credencial de máquina dedicada no cabeçalho `Authorization: Bearer`. Credenciais de leitura do painel, cookies, identidade ou proprietário enviados pelo cliente não concedem acesso. O proprietário do D1 vem da configuração verificada do servidor; as filas históricas usam um proprietário legado configurado separadamente.

| Rota | Operação por POST |
| --- | --- |
| `/api/whatsapp/events` | Envelope de evento WAHA; normaliza mensagens para a captura da Central. |
| `/api/whatsapp/group-automation` | `action: dispatch`, processa somente a fila existente de grupos. |
| `/api/request-messaging/automation` | `action: dispatch` ou `receipt`, para avisos e confirmações de solicitações. |
| `/api/operations-health/events` | Evento de saúde com workflow e campos permitidos, sem conteúdo de mensagens ou erros brutos. |
| `/api/omie/worker` | `action: claim` ou `complete`, com reserva e resultado da tarefa histórica. |
| `/api/laundry/automation` | `action: dispatch` ou `receipt`, para a fila histórica da lavanderia. |

Um GET autenticado verifica prontidão sem reservar tarefas, enviar mensagens ou gravar eventos. Configure os IDs permitidos dos workflows antes de enviar eventos de saúde.

## Configuração privada

Defina no ambiente do servidor, sem incluir valores no Git:

- `MOBILIZA_N8N_API_TOKEN`: segredo exclusivo das seis rotas.
- `MOBILIZA_N8N_DELIVERY_URL`: URL HTTPS exata do webhook de entrega; atualize também a origem permitida no adaptador e no fluxo. O endereço de exemplo não executa entregas.
- `MOBILIZA_N8N_DELIVERY_TOKEN`: segredo exclusivo do webhook de entrega.
- `LEGACY_AUTOMATION_OWNER_ID`: proprietário verificado das filas históricas.

A sessão WAHA e a configuração administrativa do Supabase também precisam estar válidas no ambiente privado. Não reutilize os tokens das APIs públicas do painel. Aplique `db/n8n-legacy-rpc.sql` no banco histórico após revisão; as seis funções concedem execução somente a `service_role`, revogando `PUBLIC`, `anon` e `authenticated`. O segredo administrativo permanece no servidor.

## Entrega e recuperação

As reservas e confirmações compartilham as transições das filas para evitar duplicação entre execuções concorrentes. Antes de reservar mensagens, a ponte verifica se a sessão WAHA está `WORKING` e pertence à conta esperada; falhas bloqueiam os envios. A captura e a reserva de tarefas Omie não dependem de WAHA disponível.

Confirmações divergentes ou incompatíveis com o estado da fila retornam HTTP 409. Entrega inconclusiva retorna HTTP 502: uma falha de rede pode ocorrer depois de o provedor receber a mensagem. Não configure repetição automática desses envios; confirme a entrega antes de reconciliar. Uma confirmação repetida com o mesmo identificador do provedor é idempotente.

O processamento legado de custos do Omie permanece em `review_required`, preservando a resposta para revisão financeira. Não calcula rateios nem infere regras financeiras ausentes. Erros de negócio usam HTTP 422; uma conclusão ambígua usa 502.

## Verificação local

Os testes foram executados com Node.js 24. Rode `npm ci`, `npm test`, `npx tsc --noEmit` e `npm run build`. Os testes usam dados sintéticos isolados.

O teste SQL `tests/n8n-legacy-sql.cjs` usa PGlite. Instale-o em um ambiente de ferramentas separado e informe o caminho do módulo em `PGLITE_MODULE`, ou disponibilize `@electric-sql/pglite` para resolução local. Sem o módulo, `npm test` imprime explicitamente `SKIP n8n-legacy-sql`; os testes da API e dos adaptadores continuam, mas isso não substitui a execução SQL. Com o módulo configurado, rode `node tests/n8n-legacy-sql.cjs` para verificar as funções, reservas, isolamento e privilégios em PostgreSQL local.
