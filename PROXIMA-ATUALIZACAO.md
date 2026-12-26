# Próxima atualização — anotações

> Versão atual: **v2.0.0**. O que entrar daqui para frente vai em "Ideias anotadas".

Pontos combinados na conversa com o João. ✅ = feito · ❓ = falta decidir/testar

## Lançado na v2.0.0 (junta tudo das betas 1.3.x)

- [x] **Televendas**: cliente, telefone, endereço, itens, pagamento (Pix / dinheiro com troco / cartão), taxa de entrega,
      horário. Imprime **comanda de entrega** + **nota do cliente**. Pedidos do dia com situação da entrega.
- [x] **Produtos em rascunho**: cadastrar, editar e **excluir** vão para "pendentes"; salvar manda tudo num commit,
      pedindo código + senha **toda vez**. Sair da aba ou fechar o programa com pendentes → aviso.
- [x] **Só Proprietário e Administrativo** mexem em produtos (por cargo; tabela `PERMISSOES` no `seguranca.js`).
- [x] **Operador do caixa**: todo orçamento/pedido grava e imprime nome e código de quem atendeu.
- [x] **Cupom com Pix** (não é DANFE) na impressora térmica, com cupom de teste. QR do Pix também no PDF.
- [x] **PDF em pasta por dia** (`Documentos\Orçamentos\2026-12-02\`).
- [x] **Proprietário muda o código** dos funcionários.
- [x] **Área do proprietário** com botão "Fechar área"; fecha sozinha ao sair de Configurações.
- [x] **Barra lateral recolhível** (Ctrl+B).
- [x] **Atualizações**: só "Procurar agora" (o programa procura e baixa sozinho); saiu o "Ver versões no GitHub".
- [x] Catálogo de preços só com "Conferir agora"; Histórico sem o botão do GitHub; leitor de lista ignora apóstrofo.


- [x] **Apagar histórico** (selecionados ou tudo), só proprietário, com código + senha na hora. A numeração não volta para trás.

## Pronto para a próxima versão (ainda não lançado)

- [x] **Funcionários iguais em todos os computadores** (`funcionarios.js`): a lista fica no computador do chatbot; cada programa guarda uma cópia para funcionar sem rede.
- [x] **Acesso de casa** para o dono e o suporte, pelo endereço `https://` da loja (passo a passo no README).
- [x] **GitHub como servidor, por enquanto** (`nuvem.js`): funcionários nos dois sentidos e relatórios para o dono, num repositório privado.
- [x] **Primeiro uso**: sem proprietário, qualquer botão do início leva ao cadastro dele.
- [x] **2.2.0 publicada** em 25/12/2026. O primeiro computador já está ligado ao repositório de dados.
- [ ] Computador da loja: atualizar para a 2.2.0, ligar pelo GitHub com um token próprio e ligar o chatbot só nele.
- [ ] Conferir se os relatórios da loja chegam e se um funcionário novo aparece nos dois lados.
- [ ] Deixar mais claro qual quadro do GitHub é qual em Configurações: o de produtos e o de loja e casa se confundem.
- [ ] Mais tarde: domínio e túnel, para o dono e o suporte verem tudo ao vivo.
- [x] **Procura versão nova a cada hora**, além de ao abrir.
- [x] **Relatório diário das 00:00 às 23:59**: fecha sozinho à meia-noite e fica guardado no computador do chatbot (ou servidor), só para o dono (Área do dono > Dias fechados e painel web). O dinheiro conta no dia em que foi pago.
- [x] **Funcionário com mais de uma função** (caixa, vendedor, galpão…).
- [x] **Procurou e não achou**: cadastra o produto na hora, com o nome digitado e os parecidos para comparar.
- [x] **Programa no telefone** (`pontes.js` + `telefone.js` + `telefone/`): as mesmas telas e regras, liberadas por QR Code. Falta testar num telefone de verdade.
- [x] **Imprimir a nota: Sim ou Não** ao receber. Enviar para o caixa ou galpão não imprime mais nada (saiu a notinha dos itens). Na entrega, pergunta se imprime a comanda.
- [x] **Galpão na tela**: responsável pela separação, itens marcáveis e correção vista sem papel.
- [x] **Quem está usando** aparece em todas as telas.
- [x] **O telefone não imprime**: no lugar, cada pedido tem uma nota em PDF (cerca de 1 KB, não é documento fiscal). Funcionário só abre as de hoje que ele fez ou recebeu; o dono abre qualquer dia, na Área do dono e no fechamento.
- [x] **Responsáveis**: atendimento, separação, liberação do galpão, caixa, entrega e cancelamento, com nome e hora, em cada pedido; resumo "Quem fez o quê" por dia.
- [x] **Bipar código novo**: abre o cadastro na hora. O código entra num produto que já existe ou num novo, com os parecidos para comparar o preço. Um cadastro aceita vários códigos (`outros_codigos`). No telefone, a câmera lê o código por foto.
- [x] **Aba Estoque** (chefia): entrada, saída, contagem e aviso de "acabando", com quem lançou. Não desconta nem bloqueia a venda.
- [ ] ❓ Estoque travando a venda: sem estoque não vende, e é preciso chamar alguém para lançar.
- [x] **WhatsApp no telefone** dentro da aba, sem segunda senha.
- [x] **Chatbot**: manda a lista a todos, também a quem fala por áudio, e confirma uma vez só. Faltou item: altera e marca como pronto. Sem forma de pagamento, o atendente pergunta. Prioridade verde, amarela (só áudio) e vermelha (não se entendem), com o tempo de espera.
- [ ] ❓ Telefone pelo servidor na internet (`servidor/`): hoje o telefone usa o computador do chatbot.
- [x] **Aba Chatbot**: o robô do WhatsApp (projeto zap-pedidos) roda dentro do programa, em UM computador da loja; os outros abrem o mesmo painel pela rede.
      Com o chatbot ligado aqui, fechar a janela deixa o programa perto do relógio. Traz sozinho os dados do aplicativo Zap Pedidos.
- [x] **Aba Caixa**: recebe sozinha os orçamentos dos vendedores e os pedidos aprovados do chatbot, de qualquer computador da loja
      (a fila fica no computador do chatbot). Pix, dinheiro com troco ou cartão; total do dia; "Venda direta" para quem não passou por vendedor.
- [x] **Aba Galpão**: o vendedor escolhe "Enviar para o caixa" ou "Enviar para o galpão primeiro" (pedido do chatbot vai para o galpão). O caixa vê "Em separação" e "Separado".
- [x] **Tela inicial** "O que você quer usar?": sem login fixo. Cada parte pede código e senha, e cada cargo abre o que é dele (tabela `TELAS_DO_CARGO` no `seguranca.js`).
- [x] **Vendas**: Consulta e Televendas viraram uma aba só, com Balcão, Entrega e WhatsApp (o chatbot). Entra com código e senha do vendedor, que vale para os orçamentos até trocar ou sair.
- [x] **Desconto**: até o limite do vendedor, direto; acima, código e senha do patrão. Todo funcionário tem senha.
- [x] **Caixa do dia** (por computador, `fechamento.js`): abre com o dinheiro da gaveta; sangria, suprimento e saída; fecha às cegas (quem está no caixa só conta o dinheiro).
- [x] **Nome novo**: o programa passa a se chamar **Alencar Central**. Os dados continuam na pasta `%APPDATA%\Orçamentos`.
- [x] **Nota de abertura do caixa**: ao abrir, imprime data, hora, nome, função e valor.
- [x] **Vendas e Caixa separados**: em Vendas, o vendedor faz orçamento, envia ao caixa ou ao galpão, ou recebe na hora (venda direta), e só vê os próprios orçamentos. No Caixa, recebe os de todos e faz venda direta, sem fazer orçamento.
- [x] **Código próprio** em cada orçamento (5 letras e números). Em Vendas > Meus orçamentos o vendedor pesquisa, altera e manda corrigido, enquanto não foi pago.
- [x] **Correção depois de impresso**: o galpão recebe um aviso vermelho com o que tirar e o que pôr, e só segue depois de imprimir a correção.
- [x] **Dono fora da loja**: no painel web, Vendas > Pedidos do dia e Caixa. Para usar de casa, o servidor precisa rodar na internet (pasta `servidor/`).
- [ ] ❓ Contratar o servidor e o domínio, e testar o `docker compose` nele.
- [ ] ❓ Fechar o código: repositório privado, com outro público só para os instaladores e o catálogo.
- [x] **Venda direta**: botão para voltar aos pedidos sem perder o que foi bipado.
- [x] **Trocar usuário do caixa**, com motivo (intervalo, almoço, fim do turno, outro). O relatório mostra os períodos de cada pessoa e o tempo de cada intervalo. Só quem está no caixa recebe; outra pessoa assume antes.
- [x] **Início** pergunta antes de voltar, e o código continua salvo até "Sair" (a Área do dono pede a senha toda vez).
- [ ] ❓ Vendedor também recebe no Caixa (essencial na configuração atual da loja). Decidir numa atualização futura se corta.
- [x] **Venda direta** no Caixa: bipar ou pesquisar já começa. Os relatórios separam venda direta, orçamento, entrega e WhatsApp.
- [x] **Área do dono** (código e senha): fechamentos de todos os caixas e pedidos do dia. Todos os pedidos da loja por dia, com impressão. Ficam no banco do computador do chatbot e não são apagados com o histórico.
- [x] **Tirar da fila** e **cancelar entrega**: só com código e senha de Gerente, Administrativo ou Proprietário.
- [x] **Sem PDF automático**: enviar para o caixa não gera PDF. O PDF continua no Histórico.
- [x] **Chatbot, Cancelar e corrigir**: o pedido volta para a conversa sem avisar o cliente, para arrumar e mandar de novo.
- [x] **Cores do Cervejão Alencar**: azul do letreiro nos botões e no PDF; vermelho do galpão no ícone.
- [ ] Testar com o WhatsApp de verdade e em dois computadores da loja.

## Falta

- [ ] ❓ Testar a **impressão de verdade** na ELGIN i9 (Configurações → Impressão → escolher → "Imprimir cupom de teste").
- [x] Salvar produtos no GitHub de verdade: funcionou (02/12, cadastro e exclusão de teste pelo programa).
- [ ] ❓ Decidir com o tempo o que **Gerente, Vendedor, Funcionário** podem fazer (hoje = igual ao Caixa).

## Ideias anotadas
