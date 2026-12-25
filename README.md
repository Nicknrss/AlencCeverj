<div align="center">

<img src="programa/tela/icones/icone-192.png" width="88" alt="Ícone do Alencar Central">

# Alencar Central — Cervejão Alencar

**Programa de orçamentos, balcão e televendas para Windows.**
Os preços ficam aqui no GitHub e chegam a todos os computadores da loja em até 1 minuto — e o programa continua funcionando sem internet.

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

| | |
|---|---|
| 🔎 **Consulta e orçamento (balcão)** | Busca por nome, código, marca ou **código de barras** (funciona com leitor). Quantidade por unidade, fardo/caixa e preço de comércio. |
| 📋 **Orçamento por lista** | Cola a lista do cliente (`2 fardos coca 2l`, `heineken 269 x3`…) e o programa acha os produtos. Você confere e ajusta antes de adicionar. |
| 🛵 **Vendas > Entrega** | Pedido com entrega: cliente, endereço, pagamento (Pix, dinheiro com troco, cartão) e taxa. Imprime a **comanda do entregador** e a **nota do cliente**. |
| 🧾 **Cupom com Pix** | Impressora térmica (ex.: Elgin i9) com **QR Code do Pix já com o valor**. O PDF também sai com o QR. *Não é documento fiscal.* |
| 👥 **Funcionários e cargos** | Cada pessoa entra com código e senha e abre só o que é do cargo dela. Cada orçamento registra **quem atendeu**. |
| 🏷️ **Desconto especial** | Até o limite (%) do vendedor, direto. Acima dele, com código e senha do patrão. O cupom mostra quem autorizou. |
| 📦 **Cadastro de produtos** | Cadastrar, editar e excluir num **rascunho**; tudo vai para o GitHub de uma vez, com a senha de quem pode. |
| ⏱️ **Preços sempre em dia** | Confere o GitHub **a cada minuto**, sem API, e guarda uma cópia para trabalhar **sem internet**. |
| 🔄 **Atualiza sozinho** | Ao abrir, procura versão nova nos Releases, baixa e avisa "Reiniciar e atualizar". |
| 🌓 **Claro e escuro** | Tema claro, escuro ou igual ao Windows. Barra lateral recolhível (Ctrl+B). |

## 📸 Telas

<table>
  <tr>
    <td width="50%"><img src="docs/imagens/televendas.png" alt="Televendas"><br><sub><b>Televendas</b> — cliente, entrega e pedidos do dia</sub></td>
    <td width="50%"><img src="docs/imagens/lista.png" alt="Orçamento por lista"><br><sub><b>Orçamento por lista</b> — conferência de cada linha</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/imagens/produtos.png" alt="Produtos"><br><sub><b>Produtos</b> — alterações pendentes até salvar no GitHub</sub></td>
    <td width="50%"><img src="docs/imagens/configuracoes.png" alt="Configurações"><br><sub><b>Configurações</b> — tema escuro, impressão e atualizações</sub></td>
  </tr>
</table>

---

## ⬇️ Instalar

1. Em **[Releases](https://github.com/Nicknrss/AlencCeverj/releases/latest)**, baixe o `Alencar-Central-Setup-<versão>.exe`.
2. Abra o instalador. O Windows pode mostrar **"O Windows protegeu o computador"** (o programa não tem assinatura digital paga): clique em **Mais informações → Executar assim mesmo**.
3. Pronto: atalho **Alencar Central** na Área de Trabalho. As próximas versões chegam sozinhas.

## 🚀 Primeiros passos (uma vez em cada computador)

1. **Configurações → Cadastrar o primeiro proprietário** (código, nome e senha).
2. **Novo funcionário** para cada pessoa: código, nome, senha, **cargo** e desconto máximo.
3. **Impressão:** escolha a impressora térmica e clique em **Imprimir cupom de teste**.
4. **Pix do cupom** (área do proprietário): chave, nome de quem recebe e cidade.
5. **GitHub** (área do proprietário): cole o token para poder cadastrar produtos pelo programa — veja [Token do GitHub](#-token-do-github).
6. No dia a dia, escolha na tela inicial o que usar. Entre com o seu código e senha.

## 🧭 Usando

<details>
<summary><b>Vendas > Balcão</b></summary>

- Digite o nome, código ou passe o leitor de código de barras. `/` ou `Ctrl+K` volta para a busca.
- No produto aberto: quantidade por modalidade (unidade, fardo, comércio) e **Enter** adiciona.
- **Aplicar desconto especial**: % ou R$, motivo, código e senha de quem autoriza.
- **Enviar para o caixa**, **Enviar para o galpão primeiro** ou **Receber agora (venda direta)**. Cada orçamento ganha um código próprio, impresso na notinha.
- **Meus orçamentos**: pesquise pelo código, altere e mande corrigido enquanto não foi pago. Se o galpão já imprimiu, ele recebe o que tirar e o que pôr e imprime de novo.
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
4. **Enviar para o caixa** ou **Enviar para o galpão primeiro** → **comanda de entrega** + **nota do cliente** (com QR do Pix quando for Pix).
5. **Pedidos de hoje**: *Saiu para entrega → Entregue* (ou Cancelar), reimprimir e PDF.
</details>

<details>
<summary><b>Produtos (cadastro)</b></summary>

- **Novo produto** ou clique numa linha para editar/excluir. Campos: código, nome, marca, categoria, volume, código de barras, embalagem, 4 preços (a unidade comércio é calculada sozinha), observação e ativo.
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
- O dono vê os pedidos do dia e os fechamentos na **Área do dono** e no painel web (**Vendas**). Para ver fora da loja, veja [`servidor/LEIA-ME.md`](servidor/LEIA-ME.md).
</details>

## 👥 Cargos e permissões

| Cargo | Vendas | Caixa | Galpão | Chatbot e Histórico | Salvar produtos | Funcionários, Pix, token, apagar histórico |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| **Proprietário** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Administrativo** | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| **Gerente** | ✅ | ✅ | ✅ | ✅ | — | — |
| **Vendedor** e outros | ✅ | ✅ | — | ✅ | — | — |
| **Caixa** | — | ✅ | — | — | — | — |
| **Galpão** | — | — | ✅ | — | — | — |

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
- Senhas dos funcionários ficam **só no computador** (`%APPDATA%\Orçamentos\seguranca.json`), guardadas como hash *scrypt* — nunca no GitHub, porque o repositório é público.
- 5 tentativas erradas seguidas: espera de 30 segundos.
- Orçamentos, clientes e pedidos ficam **só no computador** (`%APPDATA%\Orçamentos\orcamentos.json`).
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
│  ├─ seguranca.js             ← funcionários, cargos/permissões e descontos
│  ├─ orcamentos.js            ← orçamentos e pedidos de televendas + página do PDF
│  ├─ cupom.js / pix.js        ← cupom térmico (nota e comanda) e Pix copia e cola
│  ├─ impressao.js             ← envia o cupom direto para a impressora térmica
│  ├─ preferencias.js          ← tema, loja, intervalo, impressora, Pix e token
│  ├─ atualizacao.js           ← atualização automática pelos Releases
│  ├─ catalogo.js              ← regras do catálogo (usadas pelo programa e pelo Actions)
│  ├─ tela/                    ← a interface (HTML, CSS e JavaScript)
│  └─ testes/                  ← testes automáticos
├─ ferramentas/conferir-catalogo.js
├─ docs/imagens/               ← imagens deste README
└─ .github/workflows/
   ├─ conferir-catalogo.yml    ← confere o catálogo a cada mudança e de 6 em 6 horas
   └─ gerar-exe.yml            ← gera o instalador quando um Release é publicado
```
</details>

## 📦 Lançar uma versão nova

1. Aumente o `"version"` em `programa/package.json` (e no `package.json` da raiz).
2. **Releases → Draft a new release → Choose a tag** → `v` + a versão (ex.: `v2.0.1`) → **Create new tag**. Beta? Marque *Set as a pre-release*.
3. **Publish release**. O workflow **Gerar instalador (.exe)** anexa o `.exe`, o `.blockmap` e o `latest.yml` (~5 minutos).
4. Os programas instalados encontram a versão nova sozinhos ao abrir e mostram **Reiniciar e atualizar**.

Preço novo **não** precisa de versão nova: chega pela pasta `data/`.
