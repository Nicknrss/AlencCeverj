"use strict";

// Tela do programa de orçamentos.
// Os produtos e preços chegam do GitHub pelo programa (window.loja, ver preload.js);
// esta tela não acessa a internet nem o computador diretamente.

// =====================================================================
// 1. UTILIDADES
// =====================================================================

function formatarReais(centavos) {
  if (centavos === null || centavos === undefined) return "—";
  const sinal = centavos < 0 ? "-" : "";
  const absoluto = Math.abs(centavos);
  const reais = Math.floor(absoluto / 100).toLocaleString("pt-BR");
  const resto = String(absoluto % 100).padStart(2, "0");
  return `${sinal}R$ ${reais},${resto}`;
}

function formatarData(iso) {
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function normalizar(texto) {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function plural(n, singular, varios) {
  return `${n} ${n === 1 ? singular : varios}`;
}

function el(tag, props = {}, ...filhos) {
  const elemento = document.createElement(tag);
  for (const [chave, valor] of Object.entries(props)) {
    if (chave.startsWith("on")) elemento.addEventListener(chave.slice(2), valor);
    else if (chave === "class") elemento.className = valor;
    else if (chave === "role" || chave.includes("-")) elemento.setAttribute(chave, valor);
    else elemento[chave] = valor;
  }
  for (const filho of filhos.flat()) {
    if (filho === null || filho === undefined || filho === false) continue;
    elemento.append(filho);
  }
  return elemento;
}

const DESENHOS = {
  busca: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  fechar: '<path d="M6 6l12 12M18 6L6 18"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  menos: '<path d="M5 12h14"/>',
  lixeira: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  documento: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  certo: '<path d="M5 12l5 5L20 7"/>',
};

function icone(nome) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "icone");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = DESENHOS[nome];
  return svg;
}

function atalho(teclas, texto) {
  return el("span", { class: "atalho" }, teclas.map((tecla) => el("kbd", {}, tecla)), texto);
}

const TEM_TECLADO = window.matchMedia("(hover: hover)").matches;

let temporizadorAviso;
function aviso(texto, erro = false) {
  const caixa = document.getElementById("aviso");
  caixa.textContent = texto;
  caixa.className = erro ? "aviso erro" : "aviso";
  caixa.hidden = false;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => { caixa.hidden = true; }, erro ? 4000 : 2200);
}

// =====================================================================
// 2. CATÁLOGO: vem do GitHub (ou da cópia salva) e fica na memória para a busca ser instantânea
// =====================================================================

let catalogo = [];

const MODALIDADES = [
  ["UNIDADE_NORMAL", "unidade"],
  ["EMBALAGEM_NORMAL", "embalagem"],
  ["EMBALAGEM_COMERCIO", "embalagem_comercio"],
  ["UNIDADE_COMERCIO", "unidade_comercio"],
];

// Converte um produto do JSON (preços em reais) para o formato que a tela usa (centavos).
function produtoParaTela(produto) {
  const soUnidade = produto.embalagem === null;
  const tipo = soUnidade ? "Unidade" : produto.embalagem.tipo;
  const nomes = {
    UNIDADE_NORMAL: "Unidade",
    EMBALAGEM_NORMAL: tipo,
    EMBALAGEM_COMERCIO: `${tipo} comércio`,
    UNIDADE_COMERCIO: "Unidade comércio",
  };
  return {
    codigo: produto.codigo,
    nome: produto.nome,
    categoria: produto.categoria,
    so_unidade: soUnidade,
    tipo_embalagem: tipo,
    quantidade_embalagem: soUnidade ? 1 : produto.embalagem.quantidade,
    precos: MODALIDADES.map(([modalidade, chave]) => ({
      modalidade,
      nome: nomes[modalidade],
      valor_centavos: produto.precos[chave] === null ? null : Math.round(produto.precos[chave] * 100),
      oculto: soUnidade && (modalidade === "EMBALAGEM_NORMAL" || modalidade === "EMBALAGEM_COMERCIO"),
    })),
    nomeNormalizado: normalizar(produto.nome),
    chaveBusca: normalizar(`${produto.codigo} ${produto.nome} ${produto.categoria}`),
  };
}

function usarCatalogo(dados) {
  if (!dados) return;
  catalogo = dados.produtos.filter((produto) => produto.ativo).map(produtoParaTela);
  atualizarPrecosDoCarrinho();
}

// Pílula no topo: diz se os preços estão em dia com o GitHub.
function mostrarEstado(estado) {
  const botao = document.getElementById("estado-catalogo");
  const hora = estado.conferidoEm
    ? new Date(estado.conferidoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : "";
  const textos = {
    iniciando: "Carregando preços…",
    atualizado: `Preços em dia · conferido às ${hora}`,
    aguardando: "Preços novos chegando…",
    offline: "Sem internet · usando cópia salva",
    erro: "Catálogo do GitHub com erro · usando cópia salva",
  };
  botao.dataset.situacao = estado.situacao;
  document.getElementById("estado-texto").textContent =
    estado.totalProdutos === 0 && estado.situacao !== "iniciando"
      ? "Sem catálogo · conecte à internet"
      : textos[estado.situacao];
  const versao = estado.versao && estado.versao.atualizado_em
    ? `Catálogo de ${formatarData(estado.versao.atualizado_em)}, ${plural(estado.totalProdutos, "produto", "produtos")}.`
    : "";
  botao.title = `${estado.mensagem || ""}\n${versao}\nClique para conferir agora.`.trim();
  document.getElementById("historico-versao").textContent = versao;
}

async function carregarCatalogo() {
  const { estado, dados } = await window.loja.obterCatalogo();
  usarCatalogo(dados);
  mostrarEstado(estado);
}

async function conferirAgora() {
  document.getElementById("estado-texto").textContent = "Conferindo no GitHub…";
  const estado = await window.loja.conferirAgora();
  mostrarEstado(estado);
  aviso(estado.mensagem, estado.situacao === "erro" || estado.situacao === "offline");
}

function filtrarCatalogo(termo) {
  const palavras = normalizar(termo).split(/\s+/).filter(Boolean);
  if (palavras.length === 0) return [];
  const prioridade = (produto) =>
    produto.codigo.startsWith(palavras[0]) || produto.nomeNormalizado.startsWith(palavras[0]) ? 0 : 1;
  return catalogo
    .filter((produto) => palavras.every((palavra) => produto.chaveBusca.includes(palavra)))
    .sort((a, b) => prioridade(a) - prioridade(b) || a.codigo.localeCompare(b.codigo));
}

function precoDe(produto, modalidade) {
  return produto.precos.find((preco) => preco.modalidade === modalidade);
}

function destacar(texto, termo) {
  const base = normalizar(texto);
  if (base.length !== texto.length) return [texto];
  const marcado = new Array(texto.length).fill(false);
  for (const palavra of normalizar(termo).split(/\s+/).filter(Boolean)) {
    const inicio = base.indexOf(palavra);
    if (inicio < 0) continue;
    for (let i = inicio; i < inicio + palavra.length; i++) marcado[i] = true;
  }
  const partes = [];
  let i = 0;
  while (i < texto.length) {
    let j = i;
    while (j < texto.length && marcado[j] === marcado[i]) j++;
    const pedaco = texto.slice(i, j);
    partes.push(marcado[i] ? el("mark", {}, pedaco) : pedaco);
    i = j;
  }
  return partes;
}

// =====================================================================
// 3. COMPONENTE DE BUSCA (igual à barra de endereço do navegador)
// =====================================================================

function criarBusca(campo, lista, aoEscolher) {
  let resultados = [];
  let selecionado = 0;

  function desenhar() {
    const termo = campo.value;
    if (termo.trim() === "") {
      fechar();
      return;
    }
    resultados = filtrarCatalogo(termo);
    selecionado = 0;

    const itens = resultados.map((produto, i) => {
      // preço que aparece na sugestão: o do fardo/caixa; para quem é vendido só por unidade, o da unidade
      const embalagem = precoDe(produto, produto.so_unidade ? "UNIDADE_NORMAL" : "EMBALAGEM_NORMAL");
      return el("li", {
        id: `${lista.id}-${i}`,
        class: "sugestao",
        role: "option",
        onmousemove: () => { if (selecionado !== i) { selecionado = i; marcar(false); } },
        onmousedown: (evento) => { evento.preventDefault(); escolher(i); },
      },
        el("span", { class: "sugestao-codigo" }, produto.codigo),
        el("span", { class: "sugestao-nome" }, destacar(produto.nome, termo)),
        el("span", { class: "etiqueta" }, produto.categoria),
        el("span", { class: "sugestao-preco" },
          embalagem.valor_centavos === null ? "" : `${embalagem.nome} ${formatarReais(embalagem.valor_centavos)}`),
      );
    });

    if (itens.length === 0) {
      lista.replaceChildren(el("li", { class: "sugestao-vazia" }, `Nenhum produto encontrado para "${termo.trim()}".`));
    } else {
      lista.replaceChildren(
        ...itens,
        TEM_TECLADO
          ? el("li", { class: "sugestao-rodape", "aria-hidden": "true" },
              atalho(["↑", "↓"], "escolher"), atalho(["Enter"], "abrir"), atalho(["Esc"], "fechar"))
          : null,
      );
    }
    lista.hidden = false;
    campo.setAttribute("aria-expanded", "true");
    marcar(true);
  }

  function marcar(rolar) {
    lista.querySelectorAll(".sugestao").forEach((item, i) => {
      item.setAttribute("aria-selected", String(i === selecionado));
    });
    const atual = lista.querySelector('[aria-selected="true"]');
    if (atual) {
      campo.setAttribute("aria-activedescendant", atual.id);
      if (rolar) atual.scrollIntoView({ block: "nearest" });
    } else {
      campo.removeAttribute("aria-activedescendant");
    }
  }

  function escolher(i) {
    const produto = resultados[i];
    if (!produto) return;
    fechar();
    aoEscolher(produto);
  }

  function fechar() {
    lista.hidden = true;
    campo.setAttribute("aria-expanded", "false");
    campo.removeAttribute("aria-activedescendant");
  }

  campo.addEventListener("input", desenhar);
  campo.addEventListener("focus", () => { if (campo.value.trim()) desenhar(); });
  campo.addEventListener("blur", fechar);
  campo.addEventListener("keydown", (evento) => {
    const aberta = !lista.hidden && resultados.length > 0;
    if (evento.key === "ArrowDown") {
      evento.preventDefault();
      if (lista.hidden) desenhar();
      else if (aberta) { selecionado = Math.min(selecionado + 1, resultados.length - 1); marcar(true); }
    } else if (evento.key === "ArrowUp") {
      evento.preventDefault();
      if (aberta) { selecionado = Math.max(selecionado - 1, 0); marcar(true); }
    } else if (evento.key === "PageDown" && aberta) {
      evento.preventDefault();
      selecionado = Math.min(selecionado + 5, resultados.length - 1);
      marcar(true);
    } else if (evento.key === "PageUp" && aberta) {
      evento.preventDefault();
      selecionado = Math.max(selecionado - 5, 0);
      marcar(true);
    } else if (evento.key === "Enter") {
      evento.preventDefault();
      if (aberta) escolher(selecionado);
    } else if (evento.key === "Escape") {
      if (!lista.hidden) fechar();
      else campo.value = "";
    }
  });

  return {
    limpar() { campo.value = ""; fechar(); },
    focar() { campo.focus(); },
  };
}

// =====================================================================
// 4. PRODUTO ABERTO: escolher quantidades e adicionar ao orçamento
// =====================================================================

let buscaConsulta;

function mostrarInicioConsulta() {
  document.getElementById("detalhe").replaceChildren(
    el("div", { class: "vazio-grande" },
      icone("busca"),
      el("h2", {}, "Busque um produto"),
      el("p", {}, "Comece a digitar o nome ou o código. As sugestões aparecem na hora."),
      TEM_TECLADO
        ? el("div", { class: "atalhos" },
            atalho(["↑", "↓"], "escolher"),
            atalho(["Enter"], "abrir e adicionar"),
            atalho(["Esc"], "voltar"),
            atalho(["/"], "ir para a busca"))
        : null,
    ),
  );
}

function voltarParaBusca() {
  buscaConsulta.limpar();
  mostrarInicioConsulta();
  if (TEM_TECLADO) buscaConsulta.focar();
}

function textoSecundario(produto, preco) {
  const qtd = produto.quantidade_embalagem;
  if (produto.so_unidade) {
    return preco.modalidade === "UNIDADE_COMERCIO" ? "1 unidade, preço de comércio" : "1 unidade";
  }
  if (preco.modalidade === "EMBALAGEM_NORMAL" || preco.modalidade === "EMBALAGEM_COMERCIO") {
    return `${qtd} unidades`;
  }
  if (preco.modalidade === "UNIDADE_COMERCIO") {
    return `${produto.tipo_embalagem.toLowerCase()} comércio ÷ ${qtd}`;
  }
  return "1 unidade";
}

function descricaoEmbalagem(produto) {
  if (produto.so_unidade) return `${produto.categoria} · vendido só por unidade`;
  return `${produto.categoria} · ${produto.tipo_embalagem} com ${produto.quantidade_embalagem} unidades`;
}

function controleQuantidade(campo, aoMudar) {
  const passo = (delta) => {
    campo.value = String(Math.max(0, Number(campo.value || 0) + delta));
    aoMudar();
  };
  return el("div", { class: "qtd" },
    el("button", { type: "button", tabIndex: -1, ariaLabel: "Diminuir", onclick: () => passo(-1) }, icone("menos")),
    campo,
    el("button", { type: "button", tabIndex: -1, ariaLabel: "Aumentar", onclick: () => passo(1) }, icone("mais")),
  );
}

function abrirProduto(produto) {
  const linhas = [];
  const totalProduto = el("strong", {}, formatarReais(0));
  const botaoAdicionar = el("button", { class: "botao botao-principal", disabled: true, onclick: adicionar },
    "Adicionar ao orçamento", TEM_TECLADO ? el("kbd", {}, "Enter") : null);

  const corpo = produto.precos.filter((preco) => !preco.oculto).map((preco) => {
    const disponivel = preco.valor_centavos !== null;
    const nome = el("div", { class: "modalidade-nome" },
      preco.nome, el("span", { class: "modalidade-sub" }, textoSecundario(produto, preco)));
    const valor = el("div", { class: "modalidade-preco" },
      disponivel ? formatarReais(preco.valor_centavos) : "não vende");

    if (!disponivel) {
      return el("div", { class: "linha-modalidade indisponivel" }, nome, valor, el("div", { class: "vazio-qtd" }), el("div", { class: "modalidade-subtotal" }));
    }

    const campo = el("input", {
      type: "text",
      inputMode: "numeric",
      autocomplete: "off",
      placeholder: "0",
      "aria-label": `Quantidade — ${preco.nome}`,
    });
    const subtotal = el("div", { class: "modalidade-subtotal" });
    const linha = { preco, campo, subtotal };
    linhas.push(linha);

    campo.addEventListener("input", () => {
      campo.value = campo.value.replace(/\D/g, "").slice(0, 5);
      recalcular();
    });
    campo.addEventListener("focus", () => campo.select());
    campo.addEventListener("keydown", (evento) => teclaNaQuantidade(evento, linha));

    return el("div", { class: "linha-modalidade" }, nome, valor, controleQuantidade(campo, recalcular), subtotal);
  });

  function quantidade(linha) {
    return Number(linha.campo.value || 0);
  }

  function recalcular() {
    let total = 0;
    for (const linha of linhas) {
      const valor = quantidade(linha) * linha.preco.valor_centavos;
      linha.subtotal.textContent = valor ? formatarReais(valor) : "";
      total += valor;
    }
    totalProduto.textContent = formatarReais(total);
    botaoAdicionar.disabled = total === 0;
  }

  function teclaNaQuantidade(evento, linha) {
    const i = linhas.indexOf(linha);
    if (evento.key === "ArrowDown") {
      evento.preventDefault();
      linhas[Math.min(i + 1, linhas.length - 1)].campo.focus();
    } else if (evento.key === "ArrowUp") {
      evento.preventDefault();
      if (i === 0) buscaConsulta.focar();
      else linhas[i - 1].campo.focus();
    } else if (evento.key === "+" || evento.key === "-") {
      evento.preventDefault();
      linha.campo.value = String(Math.max(0, quantidade(linha) + (evento.key === "+" ? 1 : -1)));
      recalcular();
    } else if (evento.key === "Enter") {
      evento.preventDefault();
      adicionar();
    } else if (evento.key === "Escape") {
      evento.preventDefault();
      voltarParaBusca();
    }
  }

  function adicionar() {
    const escolhidas = linhas.filter((linha) => quantidade(linha) > 0);
    if (escolhidas.length === 0) {
      aviso("Digite a quantidade antes de adicionar.", true);
      return;
    }
    for (const linha of escolhidas) adicionarAoCarrinho(produto, linha.preco, quantidade(linha));
    aviso(`${produto.nome}: ${escolhidas.map((l) => `${quantidade(l)} × ${l.preco.nome.toLowerCase()}`).join(", ")}`);
    voltarParaBusca();
  }

  document.getElementById("detalhe").replaceChildren(
    el("div", { class: "cartao" },
      el("div", { class: "produto-cabecalho" },
        el("div", {},
          el("span", { class: "etiqueta" }, `Código ${produto.codigo}`),
          el("h2", {}, produto.nome),
          el("p", {}, descricaoEmbalagem(produto)),
        ),
        el("button", { class: "botao-icone", ariaLabel: "Fechar", title: "Fechar (Esc)", onclick: voltarParaBusca }, icone("fechar")),
      ),
      el("div", { class: "linhas-cabecalho" },
        el("span", {}, "Modalidade"), el("span", {}, "Preço"), el("span", {}, "Quantidade"), el("span", { class: "num" }, "Subtotal")),
      corpo,
      el("div", { class: "produto-rodape" },
        TEM_TECLADO
          ? el("div", { class: "atalhos" }, atalho(["↑", "↓"], "trocar linha"), atalho(["+", "−"], "somar"), atalho(["Esc"], "voltar"))
          : null,
        el("div", { class: "produto-total" }, el("span", {}, "Total deste produto"), totalProduto),
        botaoAdicionar,
      ),
    ),
  );

  const inicial = linhas.find((l) => l.preco.modalidade === "EMBALAGEM_NORMAL") || linhas[0];
  if (inicial && TEM_TECLADO) inicial.campo.focus();
  if (!TEM_TECLADO) document.getElementById("detalhe").scrollIntoView({ behavior: "smooth", block: "start" });
}

// =====================================================================
// 5. ORÇAMENTO EM MONTAGEM (fica guardado no aparelho)
// =====================================================================

const CHAVE_CARRINHO = "orcamento-em-montagem";
let carrinho = carregarCarrinho();

function carregarCarrinho() {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_CARRINHO)) || [];
  } catch {
    return [];
  }
}

function salvarCarrinho() {
  try {
    localStorage.setItem(CHAVE_CARRINHO, JSON.stringify(carrinho));
  } catch {
    // sem armazenamento (ex.: aba anônima): o orçamento só vale até fechar a página
  }
  desenharOrcamento();
}

function adicionarAoCarrinho(produto, preco, quantidade) {
  const existente = carrinho.find(
    (item) => item.codigo === produto.codigo && item.modalidade === preco.modalidade
  );
  if (existente) {
    existente.quantidade = Math.min(existente.quantidade + quantidade, 10000);
  } else {
    carrinho.push({
      codigo: produto.codigo,
      nome: produto.nome,
      modalidade: preco.modalidade,
      nomeModalidade: preco.nome,
      precoCentavos: preco.valor_centavos,
      quantidade: Math.min(quantidade, 10000),
    });
  }
  document.getElementById("resultado-orcamento").replaceChildren();
  salvarCarrinho();
}

function mudarQuantidade(item, nova) {
  if (!Number.isInteger(nova) || nova < 1) nova = 1;
  if (nova > 10000) nova = 10000;
  item.quantidade = nova;
  salvarCarrinho();
}

function removerItem(item) {
  carrinho = carrinho.filter((outro) => outro !== item);
  salvarCarrinho();
}

function desenharOrcamento() {
  const contador = document.getElementById("contador");
  contador.hidden = carrinho.length === 0;
  contador.textContent = carrinho.length;
  document.getElementById("resumo-itens").textContent = plural(carrinho.length, "item", "itens");

  const lista = document.getElementById("itens-orcamento");
  if (carrinho.length === 0) {
    lista.replaceChildren(
      el("div", { class: "itens-vazio" },
        icone("documento"),
        el("strong", {}, "Nenhum item ainda"),
        el("span", {}, "Busque um produto, digite a quantidade e pressione Enter."),
      ),
    );
  } else {
    lista.replaceChildren(...carrinho.map(linhaDoCarrinho));
  }

  const total = carrinho.reduce((soma, item) => soma + item.precoCentavos * item.quantidade, 0);
  document.getElementById("total-orcamento").textContent = formatarReais(total);
  document.getElementById("botao-gerar").disabled = carrinho.length === 0;
}

function linhaDoCarrinho(item) {
  const campo = el("input", {
    type: "text",
    inputMode: "numeric",
    value: item.quantidade,
    "aria-label": `Quantidade de ${item.nome}`,
  });
  campo.addEventListener("change", () => mudarQuantidade(item, Number(campo.value.replace(/\D/g, ""))));
  campo.addEventListener("keydown", (evento) => { if (evento.key === "Enter") campo.blur(); });

  const controle = el("div", { class: "qtd" },
    el("button", { type: "button", ariaLabel: "Diminuir", onclick: () => mudarQuantidade(item, item.quantidade - 1) }, icone("menos")),
    campo,
    el("button", { type: "button", ariaLabel: "Aumentar", onclick: () => mudarQuantidade(item, item.quantidade + 1) }, icone("mais")),
  );

  return el("div", { class: "item" },
    el("div", { class: "item-nome" }, item.nome),
    el("button", { class: "botao-icone perigo", ariaLabel: `Remover ${item.nome}`, title: "Remover", onclick: () => removerItem(item) }, icone("lixeira")),
    el("div", { class: "item-detalhe" }, `${item.nomeModalidade} · ${formatarReais(item.precoCentavos)} cada`),
    controle,
    el("div", { class: "item-subtotal" }, formatarReais(item.precoCentavos * item.quantidade)),
  );
}

function atualizarPrecosDoCarrinho() {
  let mudou = false;
  for (const item of carrinho) {
    const produto = catalogo.find((p) => p.codigo === item.codigo);
    const preco = produto && precoDe(produto, item.modalidade);
    if (preco && preco.valor_centavos !== null && preco.valor_centavos !== item.precoCentavos) {
      item.precoCentavos = preco.valor_centavos;
      mudou = true;
    }
  }
  if (mudou) {
    salvarCarrinho();
    aviso("Alguns preços mudaram e o orçamento foi atualizado.");
  }
}

function erroDoPrograma(erro) {
  // o Electron coloca "Error invoking remote method ...: Error: " na frente da mensagem
  return String(erro.message || erro).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

async function gerarOrcamento() {
  const botao = document.getElementById("botao-gerar");
  const campoCliente = document.getElementById("cliente");
  const campoObservacao = document.getElementById("observacao");
  botao.disabled = true;

  try {
    const orcamento = await window.loja.criarOrcamento({
      cliente: campoCliente.value,
      observacao: campoObservacao.value,
      itens: carrinho.map((item) => ({
        codigo: item.codigo,
        modalidade: item.modalidade,
        quantidade: item.quantidade,
      })),
    });

    carrinho = [];
    campoCliente.value = "";
    campoObservacao.value = "";
    salvarCarrinho();

    document.getElementById("resultado-orcamento").replaceChildren(
      el("div", { class: "sucesso" },
        el("p", {}, el("strong", {}, `Orçamento nº ${orcamento.id} gerado`),
          ` · total ${formatarReais(orcamento.total_centavos)}`),
        botaoPdf(orcamento.id, "botao botao-principal botao-largo", [icone("documento"), "Abrir PDF"]),
        botaoImprimir(orcamento.id, "botao botao-largo", "🖨️ Imprimir"),
      ),
    );
    const arquivo = await window.loja.abrirPdf(orcamento.id);
    aviso(`PDF salvo em ${arquivo}`);
  } catch (erro) {
    aviso(erroDoPrograma(erro), true);
  } finally {
    botao.disabled = carrinho.length === 0;
  }
}

function botaoPdf(id, classe, conteudo) {
  const botao = el("button", { type: "button", class: classe }, conteudo);
  botao.addEventListener("click", async () => {
    botao.disabled = true;
    try {
      const arquivo = await window.loja.abrirPdf(id);
      aviso(`PDF salvo em ${arquivo}`);
    } catch (erro) {
      aviso(erroDoPrograma(erro), true);
    } finally {
      botao.disabled = false;
    }
  });
  return botao;
}

function botaoImprimir(id, classe, texto) {
  const botao = el("button", { type: "button", class: classe }, texto);
  botao.addEventListener("click", async () => {
    botao.disabled = true;
    try {
      await window.loja.imprimir(id);
    } catch (erro) {
      aviso(erroDoPrograma(erro), true);
    } finally {
      botao.disabled = false;
    }
  });
  return botao;
}

function limparOrcamento() {
  if (carrinho.length === 0) return;
  if (!confirm("Apagar todos os itens deste orçamento?")) return;
  carrinho = [];
  document.getElementById("resultado-orcamento").replaceChildren();
  salvarCarrinho();
}

// =====================================================================
// 6. HISTÓRICO (orçamentos deste computador)
// =====================================================================

function linhaVazia(colunas, texto) {
  return el("tr", { class: "tabela-vazia" }, el("td", { colSpan: colunas }, texto));
}

async function carregarHistorico() {
  const orcamentos = await window.loja.listarOrcamentos();
  document.getElementById("tabela-orcamentos").replaceChildren(
    ...(orcamentos.length === 0
      ? [linhaVazia(6, "Nenhum orçamento ainda.")]
      : orcamentos.map((o) =>
          el("tr", {},
            el("td", {}, el("strong", {}, `#${o.id}`)),
            el("td", { class: "fraco" }, formatarData(o.criado_em)),
            el("td", {}, o.cliente || el("span", { class: "fraco" }, "—")),
            el("td", { class: "num" }, o.itens.length),
            el("td", { class: "num" }, el("strong", {}, formatarReais(o.total_centavos))),
            el("td", { class: "num" },
              botaoPdf(o.id, "botao-link", "Abrir PDF"),
              " · ",
              botaoImprimir(o.id, "botao-link", "Imprimir")),
          ))),
  );
}

// =====================================================================
// 7. NAVEGAÇÃO ENTRE TELAS
// =====================================================================

function mostrarTela(nome) {
  document.body.dataset.tela = nome;
  document.querySelectorAll(".nav button").forEach((botao) => {
    botao.classList.toggle("ativa", botao.dataset.tela === nome);
  });
  window.scrollTo(0, 0);
  if (nome === "consulta" && TEM_TECLADO) buscaConsulta.focar();
  if (nome === "historico") carregarHistorico().catch((erro) => aviso(erroDoPrograma(erro), true));
}

// =====================================================================
// 8. INÍCIO
// =====================================================================

buscaConsulta = criarBusca(
  document.getElementById("campo-busca"),
  document.getElementById("sugestoes-busca"),
  abrirProduto,
);

document.querySelectorAll(".nav button").forEach((botao) => {
  botao.addEventListener("click", () => mostrarTela(botao.dataset.tela));
});
document.getElementById("botao-gerar").addEventListener("click", gerarOrcamento);
document.getElementById("botao-limpar").addEventListener("click", limparOrcamento);
document.getElementById("estado-catalogo").addEventListener("click", conferirAgora);
document.getElementById("botao-historico-precos").addEventListener("click", () => window.loja.abrirHistoricoDePrecos());

document.addEventListener("keydown", (evento) => {
  const digitando = ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName);
  const atalhoBusca = (evento.key === "/" && !digitando) || (evento.key.toLowerCase() === "k" && (evento.ctrlKey || evento.metaKey));
  if (atalhoBusca) {
    evento.preventDefault();
    if (document.body.dataset.tela !== "consulta") mostrarTela("consulta");
    buscaConsulta.focar();
  }
});

// O programa avisa toda vez que confere o GitHub (e manda o catálogo novo quando os preços mudaram).
window.loja.aoMudarCatalogo(({ estado, dados }) => {
  if (dados) {
    usarCatalogo(dados);
    aviso("Preços atualizados pelo GitHub.");
  }
  mostrarEstado(estado);
});

mostrarInicioConsulta();
desenharOrcamento();
carregarCatalogo().catch((erro) => aviso(erroDoPrograma(erro), true));
if (TEM_TECLADO) buscaConsulta.focar();
