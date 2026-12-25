<div align="center">

<img src="programa/tela/icones/icone-192.png" width="88" alt="Ícone do Alencar Central">

# Alencar Central — Cervejão Alencar

**O programa da loja inteira: vendas, entrega, WhatsApp, galpão, caixa, estoque e relatórios do dono.**
Funciona no Windows e no telefone. Os preços ficam aqui no GitHub e chegam a todos os computadores em até 1 minuto, e a loja continua vendendo sem internet.

[![Versão](https://img.shields.io/github/v/release/Nicknrss/AlencCeverj?label=vers%C3%A3o&color=0f766e)](https://github.com/Nicknrss/AlencCeverj/releases/latest)
[![Catálogo conferido](https://github.com/Nicknrss/AlencCeverj/actions/workflows/conferir-catalogo.yml/badge.svg)](https://github.com/Nicknrss/AlencCeverj/actions/workflows/conferir-catalogo.yml)
[![Instalador](https://github.com/Nicknrss/AlencCeverj/actions/workflows/gerar-exe.yml/badge.svg)](https://github.com/Nicknrss/AlencCeverj/actions/workflows/gerar-exe.yml)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4)
![Electron](https://img.shields.io/badge/Electron-45-47848F)

**[⬇️ Baixar a versão mais nova](https://github.com/Nicknrss/AlencCeverj/releases/latest)**

<img src="docs/imagens/consulta.png" alt="Tela de consulta e orçamento" width="900">

</div>

---

## ✨ O que o programa faz

> Este texto descreve a versão **2.2.0**. A 2.0.0 ainda não tem caixa, galpão, chatbot, estoque, telefone nem acesso de casa.

| Parte | Para quem | Resumo |
|---|---|---|
| 🔎 **Vendas** | Vendedor | Balcão, entrega, WhatsApp e os próprios orçamentos |
| 📦 **Galpão** | Galpão | Pega o pedido, separa item por item e libera para o caixa |
| 💵 **Caixa** | Caixa e vendedor | Recebe, faz venda direta, controla a gaveta e fecha |
| 💬 **WhatsApp** | Vendedor | Robô que lê a lista por texto ou áudio e responde com os preços |
| 📊 **Área do dono** | Proprietário | Relatório de cada dia, das 00:00 às 23:59, e fechamentos do caixa |
| 🗃️ **Estoque** | Chefia | Entradas, saídas, contagem e aviso de acabando |
| 🏷️ **Produtos** | Proprietário e Administrativo | Cadastro, preços e códigos de barras |
| 📱 **Telefone** | Todos | As mesmas telas e regras, liberadas por QR Code |
| 🏠 **De casa** | Dono e suporte | Funcionários e relatórios da loja, de qualquer lugar, pelo GitHub |

<details open>
<summary><b>Vendas</b></summary>

- Busca por nome, código, marca ou **código de barras**, com leitor ou com a câmera do telefone.
- **Não achou o produto?** Dá para cadastrar na hora. O programa mostra os parecidos com os preços, para usar um deles ou começar a partir dele. Salvar pede a senha de quem pode.
- Preço por unidade, por fardo ou caixa, e preço de comércio.
- **Orçamento por lista**: cole `2 fardos coca 2l`, `heineken 269 x3`… e confira o que o programa entendeu.
- **Entrega**: cliente, endereço, taxa, Pix, cartão ou dinheiro com troco. Acompanha *Saiu para entrega* e *Entregue*.
- **Desconto** até o limite de cada pessoa. Acima dele, com código e senha da chefia.
- Manda para o **caixa**, para o **galpão primeiro**, ou recebe na hora.
- Cada orçamento tem um **código próprio** de 5 letras e números. O vendedor pesquisa, altera e manda corrigido enquanto não foi pago, e só vê os dele.
</details>

<details open>
<summary><b>Galpão</b></summary>

- Os pedidos aparecem sozinhos. Quem pega fica como **responsável**, e o nome aparece para o vendedor e para o caixa.
- Os itens são marcados na tela, sem precisar de papel.
- Se o pedido mudar no meio, um aviso mostra **o que tirar e o que pôr**.
</details>

<details open>
<summary><b>Caixa</b></summary>

- Recebe os orçamentos de todos os vendedores e do WhatsApp, de qualquer computador da loja. Dois caixas não recebem o mesmo pedido.
- **Venda direta**: bipou, entrou. Para quem passa sem vendedor.
- Pix, cartão ou dinheiro, com o troco calculado. No fim, pergunta se imprime a nota.
- **Abertura** com o dinheiro da gaveta, **sangria**, **suprimento** e **saída** com motivo.
- **Fechamento às cegas**: quem está no caixa conta o dinheiro e não vê se faltou ou sobrou. Só o dono vê.
- **Troca de operador** com motivo (intervalo, almoço, fim do turno) e o tempo de cada ausência.
- Tirar um pedido da fila exige a senha da chefia.
</details>

<details open>
<summary><b>WhatsApp (chatbot)</b></summary>

- Entende a lista por **texto ou áudio**, responde com os itens e os preços do dia, e pergunta o que faltar: quantidade, entrega ou retirada, endereço e pagamento.
- O cliente confere e responde SIM. **Quem confirma o pedido é sempre alguém da loja.**
- Aceita correção no meio ("troca a coca por guaraná") e lembra o cadastro de quem já comprou.
- Mostra quem precisa de uma pessoa: verde, amarelo (só fala por áudio) ou vermelho (não se entenderam), com o tempo de espera. O cliente não vê isso.
- Qualquer pessoa pode **assumir** a conversa, e o robô pausa.
- Relatório por vendedor: vendas, o que não foi para frente e por quê.
- **Sem IA de nuvem e sem custo por mensagem**: tudo roda no computador da loja, inclusive a transcrição do áudio.
</details>

<details open>
<summary><b>Área do dono</b></summary>

- **Relatório do dia, das 00:00 às 23:59.** À meia-noite ele fecha sozinho e fica guardado no computador do chatbot, ou no servidor, se a loja usar um. Se estava desligado, fecha ao ligar.
- Total por forma de pagamento, vendedor, origem (balcão, entrega, WhatsApp, venda direta) e produto.
- O dinheiro conta no dia em que foi **pago**. Pedido das 23:50 pago às 00:10 fica esperando num dia e pago no outro.
- **Responsáveis** em cada pedido, com hora: quem atendeu, corrigiu, autorizou desconto, separou, liberou, recebeu, entregou ou cancelou. E o resumo **Quem fez o quê**.
- **Dias fechados** e **fechamentos** de todos os caixas, com a diferença da gaveta.
- PDF leve de cada pedido e do dia inteiro. Também abre no **painel web**.
- Só o proprietário entra, com a senha toda vez.
</details>

<details open>
<summary><b>Estoque, produtos e funcionários</b></summary>

- **Estoque** em fardos e unidades: entrada, saída, contagem, mínimo e histórico de quem lançou. Por enquanto não desconta nem bloqueia a venda.
- **Produtos**: cadastrar, editar e excluir num rascunho; tudo vai para o GitHub de uma vez. Um cadastro aceita **vários códigos de barras**.
- **Funcionários com mais de uma função**: a mesma pessoa pode ser caixa, vendedor e galpão. Abre tudo o que cada função abre, uma parte de cada vez, sem digitar a senha de novo.
- **O mesmo cadastro em todos os computadores**: cadastrou, mudou ou apagou em um, vale nos outros em até 1 minuto, inclusive no de casa.
</details>

<details open>
<summary><b>E também</b></summary>

- Impressora térmica, com **QR Code do Pix já com o valor**. Só no computador: o telefone não imprime e abre a nota em PDF.
- O nome de quem está usando aparece no alto de todas as telas.
- Preços conferidos a cada minuto, com cópia para trabalhar **sem internet**.
- Procura versão nova no GitHub **ao abrir e a cada hora**, baixa sozinho e avisa "Reiniciar e atualizar".
- Tema claro, escuro ou igual ao Windows.
</details>

### O que ele não faz

- **Não emite nota fiscal.** O cupom e o PDF são controle interno.
- **Não confere o Pix nem o cartão**: quem está no caixa confirma o pagamento.
- O estoque ainda não trava a venda.
- Para usar fora da loja, é preciso configurar o [acesso de casa](#-acessar-de-casa-dono-e-suporte) uma vez.

## 📸 Telas

<table>
  <tr>
    <td width="50%"><img src="docs/imagens/entrega.png" alt="Entrega"><br><sub><b>Entrega</b>: cliente, endereço, pagamento e pedidos do dia</sub></td>
    <td width="50%"><img src="docs/imagens/lista.png" alt="Orçamento por lista"><br><sub><b>Orçamento por lista</b>: conferência de cada linha</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/imagens/galpao.png" alt="Galpão"><br><sub><b>Galpão</b>: quem está separando cada pedido</sub></td>
    <td width="50%"><img src="docs/imagens/caixa.png" alt="Caixa"><br><sub><b>Caixa</b>: orçamentos esperando e venda direta</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/imagens/dono.png" alt="Área do dono"><br><sub><b>Área do dono</b>: relatório do dia com responsáveis</sub></td>
    <td width="50%"><img src="docs/imagens/funcionarios.png" alt="Funcionários"><br><sub><b>Funcionários</b>: mais de uma função por pessoa</sub></td>
  </tr>
</table>

<div align="center"><img src="docs/imagens/telefone.png" alt="No telefone: início, galpão e Área do dono" width="820"><br><sub><b>No telefone</b>: início, galpão e Área do dono (nomes e pedidos de exemplo)</sub></div>

---

## ⬇️ Instalar

1. Em **[Releases](https://github.com/Nicknrss/AlencCeverj/releases/latest)**, baixe o `Alencar-Central-Setup-<versão>.exe`.
2. Abra o instalador. O Windows pode mostrar **"O Windows protegeu o computador"** (o programa não tem assinatura digital paga): clique em **Mais informações → Executar assim mesmo**.
3. Pronto: atalho **Alencar Central** na Área de Trabalho. As próximas versões chegam sozinhas.

## 🚀 Primeiros passos (uma vez em cada computador)

1. **Configurações → Cadastrar o primeiro proprietário** (código, nome e senha).
2. **Novo funcionário** para cada pessoa: código, nome, senha, **funções** (uma ou várias) e desconto máximo.
3. **Impressão:** escolha a impressora térmica e clique em **Imprimir cupom de teste**.
4. **Pix do cupom** (área do proprietário): chave, nome de quem recebe e cidade.
5. **GitHub** (área do proprietário): cole o token para poder cadastrar produtos pelo programa — veja [Token do GitHub](#-token-do-github).
6. No dia a dia, escolha na tela inicial o que usar. Entre com o seu código e senha.

## 🧭 Usando

<details>
<summary><b>Vendas > Balcão</b></summary>

- Digite o nome, código ou passe o leitor de código de barras. `/` ou `Ctrl+K` volta para a busca.
- Bipou ou digitou e não achou? **Cadastrar produto** abre os parecidos. Use um deles, ponha o código bipado num que já existe, ou crie um novo. Salvar pede a senha do Proprietário ou do Administrativo.
- No produto aberto: quantidade por modalidade (unidade, fardo, comércio) e **Enter** adiciona.
- **Aplicar desconto especial**: % ou R$, motivo, código e senha de quem autoriza.
- **Enviar para o caixa**, **Enviar para o galpão primeiro** ou **Receber agora (venda direta)**. Enviar não imprime nada; ao receber, o programa pergunta **Imprimir a nota? Sim ou Não**. Cada orçamento ganha um código próprio.
- **Meus orçamentos**: pesquise pelo código, altere e mande corrigido enquanto não foi pago. Se o galpão já pegou, ele vê o que tirar e o que pôr.
</details>

<details>
<summary><b>No telefone (Vendas, Caixa e Galpão)</b></summary>

1. No computador onde o chatbot funciona: **Configurações → área do proprietário → Telefones**.
2. No Wi-Fi da loja, a pessoa aponta a câmera para o QR Code e entra com o código e a senha dela. Dá para pôr um atalho na tela inicial.
3. O nome de quem está usando aparece no alto de todas as telas, no computador e no telefone.

- Cada pessoa que recebe pelo telefone tem o próprio caixa, com abertura e fechamento. O dono vê todos na Área do dono.
- O telefone não imprime. No lugar, cada pedido tem a sua **nota em PDF** (controle interno, não é documento fiscal): cada um abre as de hoje que fez ou recebeu, e o dono abre todas.
- O botão de código de barras abre a câmera: tire uma foto do código. A leitura é feita no próprio telefone.
- Perdeu um telefone? **Desconectar** ou **Trocar o QR Code e desconectar todos**.
- Use o Wi-Fi dos funcionários, não o dos clientes: na rede da loja a conexão não é criptografada.
- Só no computador: token do GitHub, atualização do programa e onde o chatbot funciona.
</details>

<details>
<summary><b>Estoque (Gerente, Administrativo e Proprietário)</b></summary>

Entrada, saída e contagem em fardos e unidades, com quem lançou e quando. Precisa do chatbot ligado na loja, porque fica guardado no computador dele. Por enquanto a venda não desconta nem é bloqueada.

</details>

<details>
<summary><b>Galpão</b></summary>

**Separar este pedido** deixa a pessoa como responsável: o nome aparece para o galpão, o caixa e o vendedor, e ninguém mais pega o mesmo pedido (só com **Assumir no lugar**). Os itens são marcados na tela; imprimir é opcional, só no computador.
</details>

<details>
<summary><b>Orçamento por lista (Ctrl+L)</b></summary>

Cole uma coisa por linha:

```
2 fardos coca 2l
heineken 269 x3
10 un guarana 2l
uma duzia amstel latao
0053              ← código do produto
7891234567890     ← código de barras
```

- Quantidade no começo (`2`, `dois`, `uma dúzia`) ou no fim (`x3`); `fardo`/`fd`/`cx`/`pack` = embalagem; `un` = unidade; `comercio` = preço de comércio.
- Na conferência: **Certo** (tem certeza), **Confira** (empate ou parcial) e **Não achei** (fica de fora). Dá para trocar produto, quantidade e modalidade, ou "Procurar outro produto…".
- No Televendas, "Colar lista" manda os itens para o pedido.
</details>

<details>
<summary><b>Vendas > Entrega</b></summary>

1. Cliente e endereço (obrigatórios), telefone, número, bairro, complemento e referência.
2. Itens pela busca ou **Colar lista**.
3. Pagamento: **Pix**, **Dinheiro** (com "troco para" — o programa calcula quanto levar) ou **Cartão**; taxa de entrega e observação.
4. **Enviar para o caixa** ou **Enviar para o galpão primeiro** → o programa pergunta se imprime a **comanda de entrega** e a **nota do cliente** (com QR do Pix quando for Pix).
5. **Pedidos de hoje**: *Saiu para entrega → Entregue* (ou Cancelar), reimprimir e PDF.
</details>

<details>
<summary><b>Produtos (cadastro)</b></summary>

- **Novo produto** ou clique numa linha para editar/excluir. Campos: código, nome, marca, categoria, volume, códigos de barras (pode ter vários), embalagem, 4 preços (a unidade comércio é calculada sozinha), observação e ativo.
- Tudo vai para a lista de **pendentes**. **Salvar no GitHub** pede código + senha (**Proprietário** ou **Administrativo**) e manda tudo num commit só. Os outros computadores recebem em até 1 minuto.
- Sair da aba ou fechar o programa com pendentes → aviso.
</details>

<details>
<summary><b>Histórico</b></summary>

- Orçamentos e pedidos deste computador, com tipo, quem atendeu e desconto. Reabrir PDF ou reimprimir.
- **Apagar** (marcados ou tudo): só **proprietário**, com código + senha na hora. A numeração nunca volta para trás e os PDFs salvos continuam em `Documentos\Orçamentos`.
</details>

<details>
<summary><b>Caixa do dia e acesso do dono</b></summary>

- **Abrir o caixa** pede o dinheiro da gaveta e imprime a nota com data, hora, nome, função e valor.
- Só quem está no caixa vê e recebe os orçamentos dos vendedores.
- O dono vê o relatório de cada dia (00:00 às 23:59) e os fechamentos na **Área do dono** e no painel web (**Vendas**). Para ver fora da loja, veja [`servidor/LEIA-ME.md`](servidor/LEIA-ME.md).
</details>

## 🏠 Acessar de casa (dono e suporte)

### Pelo GitHub (sem domínio e sem servidor)

O GitHub guarda os funcionários e os relatórios num repositório **privado** só para isso (`Nicknrss/alencar-dados`). Este repositório aqui é público e nunca recebe esses dados.

| De casa dá para | Só na loja, por enquanto |
|---|---|
| Cadastrar, mudar e apagar funcionários | Caixa, galpão e conversas do WhatsApp ao vivo |
| Ver o relatório do dia, enviado a cada 5 minutos quando muda | Ver e mudar o estoque |
| Ver os dias fechados e os fechamentos do caixa | Abrir a nota de um pedido |
| Mudar produtos e preços | |

**Em cada computador (o da loja e o de casa):**

1. No GitHub, na conta dona do repositório: foto do perfil → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Em **Repository access**, escolha **Only select repositories** e marque só `alencar-dados`. Em **Permissions**, ponha **Contents: Read and write**.
3. No programa, abra **Configurações** e clique em **Ligar pelo GitHub** (programa novo: **Ligar à loja pelo GitHub**). Cole o token.

- Ligue primeiro o computador que já tem os funcionários. Os outros recebem a lista sozinhos.
- Os relatórios saem do **computador do chatbot**. Ligue o chatbot só no computador da loja.
- O token fica criptografado pelo Windows. Use um por computador: se um for perdido, apague só o dele no GitHub.
- Se o repositório de dados ficar público, o programa se recusa a gravar.

### Tudo ao vivo (precisa de um domínio)

O computador do chatbot guarda os dados da loja. Com um endereço seguro (`https://`) apontando para ele, o dono e o suporte usam o programa ou o telefone de qualquer lugar: relatórios, caixa, galpão, estoque, conversas e funcionários.

**Uma vez, no computador do chatbot** (ele precisa ficar ligado):

1. Tenha um domínio e adicione-o a uma conta da [Cloudflare](https://dash.cloudflare.com).
2. Em **Networking > Tunnels**, crie um túnel, escolha **Windows** e rode no computador o comando que a página mostra, como administrador.
3. No túnel, em **Routes > Add route > Published application**, escolha o endereço (ex.: `loja.seudominio.com.br`) e aponte para `http://localhost:3210`.
4. No programa, em **WhatsApp > Ajustes > Usar no celular**, ponha o endereço `https://…`.

**Em cada computador de fora:** instale o programa, abra **Configurações** e clique em **A loja já usa em outro computador**. Ponha o endereço `https://…` e a chave, que está em **WhatsApp > Ajustes > Programa da loja**. Os funcionários e os dados aparecem sozinhos.

**No telefone:** em **Configurações > Telefones**, use o QR Code "De qualquer lugar".

- **Suporte:** cadastre a pessoa como **Proprietário**, com código e senha próprios. O nome dela fica em tudo o que fizer, e apagar o cadastro tira o acesso à Área do dono.
- A **chave** abre os dados da loja: não mande em grupo nem publique.
- Computador do chatbot desligado ou sem internet: de casa não abre. A loja continua vendendo.
- Prefere não depender do computador da loja? Use um [servidor na internet](servidor/LEIA-ME.md).

## 👥 Funções e permissões

| Função | Vendas | Caixa | Galpão | Chatbot e Histórico | Salvar produtos | Funcionários, Pix, token, apagar histórico |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| **Proprietário** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Administrativo** | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| **Gerente** | ✅ | ✅ | ✅ | ✅ | — | — |
| **Vendedor** e outros | ✅ | ✅ | — | ✅ | — | — |
| **Caixa** | — | ✅ | — | — | — | — |
| **Galpão** | — | — | ✅ | — | — | — |

- **Uma pessoa pode ter várias funções**, e vale a soma: quem é Caixa e Galpão abre os dois. Fora da chefia, usa uma parte de cada vez e troca pelo **Início**, sem digitar a senha de novo.
- Pode haver vários proprietários (nunca zero). O **desconto máximo (%)** é definido por pessoa.
- As regras ficam nas tabelas `PERMISSOES` e `TELAS_DO_CARGO` em [`programa/seguranca.js`](programa/seguranca.js).

## 🖨️ Impressão e Pix

- **Térmica** (Elgin i9, bobina 80 mm, driver *Generic / Text Only*): o cupom vai direto para a impressora (ESC/POS), com acentos e QR Code nativo.
- Sem térmica escolhida, **Imprimir** usa a impressão normal do Windows.
- **Pix estático**: o QR já leva o valor do orçamento; o programa não fica sabendo do pagamento. **Não é nota fiscal** (não é DANFE/NFC-e).
- PDFs em `Documentos\Orçamentos\<ano-mês-dia>\Orcamento-0001.pdf` (ou `Televenda-0002.pdf`).

---

## 🛒 Catálogo de preços (pasta `data/`)

O "banco de dados" é o arquivo [`data/produtos_e_precos.json`](data/produtos_e_precos.json). O [`data/versao.json`](data/versao.json) guarda a "impressão digital" (sha256) dele.

<details>
<summary><b>Como o programa confere os preços sem usar a API</b></summary>

O endereço "raw" do GitHub guarda cópia por até 5 minutos, então ele sozinho não serve para conferir de minuto em minuto. O programa:

1. Pergunta qual é o **último commit** pelo mesmo endereço que o `git` usa (`github.com/<repo>.git/info/refs`), que **não tem cache**.
2. Se o commit é o mesmo, não baixa nada.
3. Se mudou, baixa o `versao.json` **daquele commit** e, se a impressão digital mudou, o catálogo do mesmo commit.
4. Confere a impressão digital e as regras e só então troca os preços, salvando a cópia em `%APPDATA%\Orçamentos\catalogo\`. Sem internet (ou com catálogo com erro), continua com a última cópia boa.
</details>

<details>
<summary><b>Mudar um preço direto no site do GitHub</b></summary>

1. Abra `data/produtos_e_precos.json` e clique no lápis (✏️).
2. Mude o número **com ponto** (`12.5`, nunca `12,50`). Modalidade que não vende = `null`.
3. **Commit changes**. O GitHub Actions confere, recalcula a `unidade_comercio` e atualiza o `versao.json` (~1 minuto). Se ficar vermelho, a aba **Actions** mostra qual produto tem erro — e os programas continuam com os preços anteriores.

```json
{
  "codigo": "0001",
  "nome": "Coca-Cola 2L",
  "marca": "Coca-Cola",
  "categoria": "Refrigerante",
  "volume": "2L",
  "codigo_barras": "7894900027013",
  "embalagem": { "tipo": "Fardo", "quantidade": 9 },
  "ativo": true,
  "precos": { "unidade": 12, "embalagem": 90, "embalagem_comercio": 82, "unidade_comercio": 9.11 },
  "observacao": "Texto que aparece na consulta"
}
```

- `marca`, `volume`, `codigo_barras` (8 a 14 números, sem repetir) e `observacao` são opcionais.
- `embalagem: null` = vendido só por unidade.
- Com embalagem, a `unidade_comercio` é calculada sozinha (embalagem comércio ÷ quantidade, meio centavo para cima).
- `ativo: false` esconde o produto da consulta sem apagá-lo.
</details>

## 🔑 Token do GitHub

Ler os preços não precisa de nada. Para o programa **gravar** produtos, ele precisa de um token (configurado uma vez por computador, na área do proprietário, guardado **criptografado pelo Windows**).

- **Jeito A — conta dona do repositório (mais seguro):** *Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token* → *Only select repositories* → `AlencCeverj` → **Contents: Read and write**.
- **Jeito B — conta colaboradora:** o fine-grained de colaborador **não grava**. Use *Tokens (classic)* com a permissão **`public_repo`**.

O botão **Salvar e testar** confere se o token grava de verdade (sem mudar nada no repositório).

## 🔒 Segurança e privacidade

- O programa já se chamou "Orçamentos"; a pasta dos dados continua com esse nome para não perder nada.
- Senhas dos funcionários ficam nos computadores da loja (`%APPDATA%\Orçamentos\seguranca.json`) e, se ligado, no repositório **privado** de dados, sempre como hash *scrypt*. Nunca neste repositório público.
- Fora da rede da loja, o programa só aceita endereço `https://`.
- 5 tentativas erradas seguidas: espera de 30 segundos.
- Orçamentos, clientes, pedidos e relatórios ficam nos computadores da loja (`%APPDATA%\Orçamentos`). Com o chatbot em uso, a fila da loja toda e os relatórios diários ficam no computador dele, ou no servidor da loja. **Nada disso vem para o GitHub.**
- Esqueceram todas as senhas de proprietário? Feche o programa e apague o `seguranca.json` (os funcionários somem e o programa pede o primeiro proprietário de novo).

---

## 🛠️ Para desenvolver

Precisa do [Node.js](https://nodejs.org) 22 ou mais novo. Na pasta principal:

```bash
npm install        # instala tudo (o programa fica em programa/)
npm start          # abre o programa sem instalar
npm test           # testes automáticos
npm run dist       # gera o instalador em programa/dist/
npm run conferir   # confere o catálogo da pasta data
```

> Se o `npm start` disser que o Electron não foi instalado, rode uma vez `node programa/node_modules/electron/install.js`.
> Para testar sem misturar com os dados reais: `set ALENC_PASTA_DADOS=C:\pasta\de\teste` antes do `npm start`.

<details>
<summary><b>Como o projeto está organizado</b></summary>

```
AlencCeverj/
├─ data/                       ← catálogo (produtos_e_precos.json) e versao.json
├─ programa/                   ← o programa (Electron)
│  ├─ main.js                  ← liga tudo e abre a janela
│  ├─ sincronizacao.js         ← lê o catálogo do GitHub (sem API) e guarda a cópia local
│  ├─ github.js                ← grava as alterações de produtos (API + token), num commit só
│  ├─ seguranca.js             ← funcionários, funções/permissões e descontos
│  ├─ funcionarios.js          ← o mesmo cadastro em todos os computadores
│  ├─ nuvem.js                 ← funcionários e relatórios no repositório privado do GitHub
│  ├─ orcamentos.js            ← orçamentos e pedidos de televendas + página do PDF
│  ├─ cupom.js / pix.js        ← cupom térmico (nota e comanda) e Pix copia e cola
│  ├─ impressao.js             ← envia o cupom direto para a impressora térmica
│  ├─ preferencias.js          ← tema, loja, intervalo, impressora, Pix e token
│  ├─ atualizacao.js           ← atualização automática pelos Releases
│  ├─ catalogo.js              ← regras do catálogo (usadas pelo programa e pelo Actions)
│  ├─ pontes.js                ← o que cada tela pode pedir, com as regras de quem entrou
│  ├─ caixa.js / fechamento.js ← fila do caixa e do galpão; gaveta e fechamentos
│  ├─ telefone.js + telefone/  ← as mesmas telas no telefone, liberadas por QR Code
│  ├─ chatbot.js + chatbot/    ← robô do WhatsApp, painel web, estoque e relatórios diários
│  ├─ tela/                    ← a interface (HTML, CSS e JavaScript)
│  └─ testes/                  ← testes automáticos
├─ servidor/                   ← o chatbot e os relatórios num servidor na internet (Docker)
├─ ferramentas/                ← conferir o catálogo e copiar o chatbot
├─ docs/imagens/               ← imagens deste README
└─ .github/workflows/
   ├─ conferir-catalogo.yml    ← confere o catálogo a cada mudança e de 6 em 6 horas
   └─ gerar-exe.yml            ← gera o instalador quando um Release é publicado
```
</details>

## 📦 Lançar uma versão nova

1. Aumente o `"version"` em `programa/package.json` (e no `package.json` da raiz).
2. **Releases → Draft a new release → Choose a tag** → `v` + a versão (ex.: `v2.1.0`) → **Create new tag**. Beta? Marque *Set as a pre-release*.
3. **Publish release**. O workflow **Gerar instalador (.exe)** anexa o `.exe`, o `.blockmap` e o `latest.yml` (~5 minutos).
4. Os programas instalados encontram a versão nova sozinhos, ao abrir ou em até uma hora, e mostram **Reiniciar e atualizar**.

Preço novo **não** precisa de versão nova: chega pela pasta `data/`.
