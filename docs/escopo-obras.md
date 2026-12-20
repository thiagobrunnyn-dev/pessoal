# Escopo por obra na revisão local

O papel regional é **Encarregado de manutenção** (`maintenance_lead`). A versão local anterior limitava o operador regional ao Pará. Duas obras paraenses do mesmo cliente ficavam dentro dessa seleção. A tabela `regional_assignments` registra histórico. A lotação financeira de uma pessoa também não representa, por si, autorização de acesso.

O Worker passa explicitamente uma política somente de leitura ao filtro regional. O contrato proposto de `MOBILIZA_MAINTENANCE_WORKSITES` é um objeto JSON indexado pelo ID do membro, com `revision` igual à revisão de autorização calculada no servidor por `WORKSITE_APPROVAL_SQL` e `worksite_ids` contendo os IDs das obras permitidas. Nenhuma atribuição foi cadastrada e nenhuma variável foi configurada. No Worker, sem política válida, a API operacional do encarregado devolve 403. A rota de sessão fica disponível. A falta do argumento de política também nega a operação quando o filtro é chamado diretamente em JavaScript. Nos testes, a lista de obras simuladas só existe na memória do processo.

A seleção de imóveis exige UF permitida e obra atribuída vinculada a centro de custo e cliente ativos. Para o encarregado, o centro só entra no catálogo se já houver imóvel no Pará com esse vínculo. A criação do primeiro vínculo da obra depende da gestão global. As consultas de ocupação herdam esse filtro e continuam verificando a versão do vínculo. A gravação da ficha também rejeita obra ausente ou alheia. Os catálogos compartilhados de veículos e prestadores continuam regionais. A verificação abrange a camada de consultas com escopo, sem alegação de cobertura de todas as rotas com SQL próprio.

## Alteração local de 20/12 sobre a v174

A migração local `0061_worksite_password_revision` acrescenta duas colunas opcionais. Não concede permissões nem altera os dados existentes. Antes de integrar, reconciliar a numeração e o snapshot com o último esquema da versão oficial. O esquema precisa existir antes da primeira requisição ao novo servidor. Voltar ao servidor anterior não exige apagar as colunas.

1. Uma conta sem as duas marcações usa a revisão atual como referência para a política. Uma marcação parcial ou contraditória impede o acesso.
2. Somente a troca de senha inicial, o reset administrativo e a recuperação por e-mail propagam a revisão de autorização no mesmo UPDATE condicional que aumenta a revisão da conta. `worksite_revision` conserva a referência de autorização. `worksite_member_revision` identifica a última revisão de conta que a conservou.
3. As sessões e as consultas protegidas continuam usando a revisão atual da conta. O servidor exige uma política válida no momento de cada requisição, com ID do membro, revisão de autorização exata e obras explícitas. A remoção da política bloqueia o acesso mesmo com sessão válida. A redefinição não copia a lista de obras nem revalida o acesso por conta própria.
4. Qualquer outro avanço da revisão da conta interrompe a continuidade. Revogar, reaprovar ou mudar o perfil exige nova aprovação da obra. Não gerar uma lista a partir dos cadastros de lotação nem sincronizar a revisão da política com cada troca de senha. Um vínculo que já estava vencido antes desta migração não é recuperado automaticamente.

O resultado incerto de uma troca continua bloqueando a sessão. Na recusa definitiva, o usuário precisa entrar novamente com a senha anterior. O teste de acesso usa o mesmo vínculo antes e depois da operação e duas obras do mesmo cliente no mesmo estado.

## Evidência e limites

`node tests/worksite-isolation.cjs` usa o fluxo local do Worker e a API de Ocupação com sessão simulada e SQLite em memória. Para o encarregado da obra A, o teste espera um único imóvel na lista, leitura e criação de quarto em A, 404 na leitura e na tentativa de gravar na obra B e zero gravações em B. Um imóvel sem obra e outro fora do Pará também ficam ocultos. O administrador recebe os quatro. Ao mover o último imóvel da obra A para Minas Gerais, o teste confirma que o centro de custo e a empresa saem do catálogo do encarregado. A alteração da revisão invalida a autorização anterior.

Antes de qualquer publicação, identificar uma fonte de atribuições aprovada e testar em homologação com contas e obras autorizadas. Conferir o painel, anexos, exportação, busca, alterações simultâneas, cadastros de pessoas e eventuais rotas sem a camada de escopo. A ausência da fonte deixa os encarregados regionais sem acesso operacional na versão local. Não foi realizado teste com contas reais.
