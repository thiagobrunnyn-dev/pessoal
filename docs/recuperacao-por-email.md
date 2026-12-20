# Recuperação por e-mail no Mobíliza

## Preparar a homologação

1. Use um projeto Supabase Auth exclusivo de homologação e um banco local ou D1 isolado, com uma conta comum de teste e uma conta ADM. Confira se os e-mails chegam a caixas controladas. O cadastro do painel pode marcar um e-mail como confirmado antes de a pessoa acessar a caixa.
2. No ambiente do servidor, confirme as variáveis de autenticação já usadas no login, inclusive a chave administrativa. Configure `MOBILIZA_PASSWORD_RECOVERY_ORIGIN` com a origem exata do painel de homologação, em HTTPS, sem caminho ou barra final. Para testes no próprio computador, o código também aceita HTTP em localhost ou 127.0.0.1. No iPhone use a origem HTTPS acessível pelo aparelho.
3. Em Supabase Auth, na lista de URLs de redirecionamento, permita a URL exata formada pela origem e `/entrar?redefinir=1`. Preserve o modelo de recuperação padrão que usa `{{ .ConfirmationURL }}`. Confira o SMTP e os limites de envio do projeto. O fluxo não exige alterar os modelos compartilhados. Se o modelo personalizado descartar o redirecionamento, a homologação precisa resolver essa incompatibilidade antes da liberação.
4. Salve como **segredo do servidor** `MOBILIZA_PASSWORD_RECOVERY_MEMBERS`, um objeto JSON no formato `{"<UID do Supabase>":"<e-mail confirmado pelo titular>"}`. Use o UUID puro como chave. Inclua apenas pares conferidos e vinculados em Equipe, sem e-mails provisórios ou de uso coletivo. A conta proprietária e vínculos legados não entram na lista. Um valor ausente, vazio ou inválido desativa o envio.
5. Confira cada ambiente separadamente. Para a produção, após aprovação, a URL de retorno prevista é `https://mobiliza.example.invalid/entrar?redefinir=1`. Nunca reutilize contas, allowlist, chaves ou bases reais na homologação.

## Conferir no Safari

1. Entre como colaborador em uma aba. Na sessão ADM de outro navegador, abra Equipe e escolha a mesma conta. Use **Enviar link de redefinição** e confirme o endereço. A resposta do provedor comprova o pedido de envio. Confira também o recebimento do e-mail. O ADM não recebe a senha ou o link.
2. Confirme que a sessão anterior ainda abre o painel antes da troca. Abra o link recebido no iPhone, informe o mesmo e-mail e escolha uma senha nova de pelo menos 12 caracteres, até 72 bytes. Conclua imediatamente, pois o código de autorização do provedor expira em poucos minutos.
3. Entre com a nova senha. Confira que a senha anterior foi recusada, a sessão anterior foi encerrada, o link não pode ser reutilizado e o mesmo cadastro conserva perfil, obras e vínculos. Se outra conta estiver aberta no navegador, saia dela antes de entrar com a conta recuperada.
4. Após o intervalo de envio, repita pela opção **Esqueci minha senha** da entrada. A tela pública apresenta a mesma confirmação para qualquer e-mail bem formado. Verifique um endereço de homologação fora da lista e confirme que ele não recebe mensagem.
5. Registre horário, etapa e resultado. Não armazene senhas, links, códigos, tokens ou capturas com dados pessoais nas evidências.

## Funcionamento e limites

- O servidor usa [PKCE do Supabase](https://supabase.com/docs/guides/auth/sessions/pkce-flow). Ele inicia e conclui a operação, o que permite abrir no iPhone um link solicitado pelo ADM em outro computador. A tela remove o código do endereço após a leitura. O servidor vincula o verificador à origem, conta, revisão e janela do envio. O código é trocado uma única vez no provedor.
- O painel aceita somente o envio mais recente na janela local de até 30 minutos. O prazo menor do provedor prevalece. O limite é de um envio por 90 segundos e três tentativas por hora para a conta. Por IP, são 12 pedidos públicos e 12 confirmações por 15 minutos.
- O pedido não altera a senha. Ao reservar a troca, o servidor aumenta a revisão da conta e invalida as sessões do painel, inclusive em caso de recusa definitiva do provedor. A revisão da autorização por obra é separada. Uma falha de comunicação após iniciar a troca pode deixar a conta temporariamente bloqueada para evitar reutilização da senha antiga. Nesse caso, aguarde o intervalo, confira o resultado e solicite outro link ou uma senha temporária ao ADM.
- Esta revisão isolada requer a migração local descrita em [Escopo por obra](escopo-obras.md). A retirada do par da lista impede o uso de links pendentes pelo painel. A desativação do envio preserva a opção existente de gerar senha temporária na Equipe.

## Evidência local

Os testes em `node tests/password-member-reset.cjs` usam SQLite em memória e simulam as chamadas ao Supabase. Também execute `node tests/password-access.cjs`, `node tests/password-resume.cjs` e `node tests/password-member-link.cjs`. A entrega de e-mail, os [redirecionamentos configurados](https://supabase.com/docs/guides/auth/redirect-urls) e o uso no Safari exigem validação no ambiente de homologação.
