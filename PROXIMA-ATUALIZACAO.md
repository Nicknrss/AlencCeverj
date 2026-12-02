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

## Falta

- [ ] ❓ Testar a **impressão de verdade** na ELGIN i9 (Configurações → Impressão → escolher → "Imprimir cupom de teste").
- [x] Salvar produtos no GitHub de verdade: funcionou (02/12, cadastro e exclusão de teste pelo programa).
- [ ] ❓ Decidir com o tempo o que **Gerente, Vendedor, Funcionário** podem fazer (hoje = igual ao Caixa).

## Ideias anotadas
