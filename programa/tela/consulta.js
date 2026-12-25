"use strict";

// Aba Consulta: busca de produtos, orçamento em montagem, desconto especial e histórico.
// Usa as ferramentas do base.js.

const TEM_TECLADO = window.matchMedia("(hover: hover)").matches;

// =====================================================================
// 1. CATÁLOGO: vem do GitHub (ou da cópia salva) e fica na memória para a busca ser instantânea
// =====================================================================

let catalogo = [];          // produtos ativos, no formato da tela (preços em centavos)
let catalogoBruto = null;   // o JSON do GitHub como veio (a aba Produtos usa este, com os inativos)

const MODALIDADES = [
  ["UNIDADE_NORMAL", "unidade"],
  ["EMBALAGEM_NORMAL", "embalagem"],
  ["EMBALAGEM_COMERCIO", "embalagem_comercio"],
  ["UNIDADE_COMERCIO", "unidade_comercio"],
];

// um cadastro pode ter vários códigos de barras; alguns leitores tiram ou põem um zero na frente
const codigosDoProduto = (p) => [p.codigo_barras, ...(p.outros_codigos || [])].filter(Boolean);
const semZeros = (codigo) => String(codigo).replace(/^0+/, "");
const temCodigo = (p, lido) => codigosDoProduto(p).some((c) => semZeros(c) === semZeros(lido));
const eCodigoDeBarras = (texto) => /^\d{8,14}$/.test(texto.trim());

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
    marca: produto.marca || "",
    volume: produto.volume || "",
    codigo_barras: produto.codigo_barras || "",
    outros_codigos: produto.outros_codigos || [],
    observacao: produto.observacao || "",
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
    chaveBusca: normalizar(`${produto.codigo} ${produto.nome} ${produto.marca || ""} ${produto.categoria} ${codigosDoProduto(produto).join(" ")}`),
  };
}

function usarCatalogo(dados) {
  if (!dados) return;
  catalogoBruto = dados;
  catalogo = dados.produtos.filter((produto) => produto.ativo).map(produtoParaTela);
  atualizarPrecosDoCarrinho();
  if (typeof aoMudarCatalogoProdutos === "function") aoMudarCatalogoProdutos();
}

// Indicador na barra lateral: diz se os preços estão em dia com o GitHub.
function mostrarEstado(estado) {
  const botao = document.getElementById("estado-catalogo");
  const hora = estado.conferidoEm ? formatarHora(estado.conferidoEm) : "";
  const textos = {
    iniciando: "Carregando preços…",
    atualizado: `Preços em dia · ${hora}`,
    aguardando: "Preços novos chegando…",
    offline: "Sem internet · cópia salva",
    erro: "Erro no GitHub · cópia salva",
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
  ultimoEstadoCatalogo = estado;
  if (typeof aoMudarEstadoCatalogo === "function") aoMudarEstadoCatalogo(estado);
}
let ultimoEstadoCatalogo = null;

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
  // leitor de código de barras: o número inteiro bate com um produto → só ele
  const barras = termo.trim();
  if (eCodigoDeBarras(barras)) {
    const exato = catalogo.find((produto) => temCodigo(produto, barras));
    if (exato) return [exato];
  }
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

// Bipou ou digitou um produto que ninguém tem: oferece o cadastro (bipar.js).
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
      substituir(lista, el("li", { class: "sugestao-vazia" },
        el("span", {}, eCodigoDeBarras(termo) ? `O código ${termo.trim()} não está cadastrado.` : `Nenhum produto encontrado para "${termo.trim()}".`),
        termo.trim().length > 1 ? el("button", { type: "button", class: "botao botao-secundario", onmousedown: (evento) => { evento.preventDefault(); cadastrar(); } }, icone("mais"), "Cadastrar produto") : null));
    } else {
      substituir(lista,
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

  function cadastrar() {
    fechar();
    produtoNaoCadastrado(campo.value.trim(), aoEscolher);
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
      else if (campo.value.trim().length > 1 && !filtrarCatalogo(campo.value).length) cadastrar();
    } else if (evento.key === "Escape") {
      if (!lista.hidden) fechar();
      else campo.value = "";
    }
  });

  const camera = botaoLerCodigo((codigo) => {
    campo.value = codigo;
    resultados = filtrarCatalogo(codigo);
    if (resultados.length) escolher(0); else cadastrar();
  });
  if (camera) { campo.after(camera); campo.classList.add("com-camera"); }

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
  const partes = [produto.marca, produto.volume, produto.categoria].filter(Boolean);
  partes.push(produto.so_unidade ? "vendido só por unidade" : `${produto.tipo_embalagem} com ${produto.quantidade_embalagem} unidades`);
  return partes.join(" · ");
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

// Escolheu na busca. Na venda direta, bipou = já entra 1 unidade; bipar de novo soma mais uma.
function escolherProduto(produto, lido) {
  const unidade = precoDe(produto, "UNIDADE_NORMAL");
  const bipou = eCodigoDeBarras(lido) && temCodigo(produto, lido.trim());
  if (vendaDireta && !atendente && bipou && unidade && unidade.valor_centavos !== null) {
    adicionarAoCarrinho(produto, unidade, 1);
    aviso(`${produto.nome}: + 1 unidade`);
    buscaConsulta.limpar();
    buscaConsulta.focar();
    return;
  }
  abrirProduto(produto);
}

function abrirProduto(produto) {
  const linhas = [];
  const totalProduto = el("strong", {}, formatarReais(0));
  const botaoAdicionar = el("button", { class: "botao botao-principal", disabled: true, onclick: adicionar },
    "Adicionar", TEM_TECLADO ? el("kbd", {}, "Enter") : null);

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

  async function adicionar() {
    const escolhidas = linhas.filter((linha) => quantidade(linha) > 0);
    if (escolhidas.length === 0) {
      aviso("Digite a quantidade antes de adicionar.", true);
      return;
    }
    if (!(await garantirAtendente())) return;
    for (const linha of escolhidas) adicionarAoCarrinho(produto, linha.preco, quantidade(linha));
    aviso(`${produto.nome}: ${escolhidas.map((l) => `${quantidade(l)} × ${l.preco.nome.toLowerCase()}`).join(", ")}`);
    voltarParaBusca();
  }

  document.getElementById("detalhe").replaceChildren(
    el("div", { class: "cartao" },
      el("div", { class: "produto-cabecalho" },
        el("div", {},
          el("div", { class: "produto-etiquetas" },
            el("span", { class: "etiqueta" }, `Código ${produto.codigo}`),
            produto.codigo_barras ? el("span", { class: "etiqueta" }, produto.outros_codigos.length ? plural(produto.outros_codigos.length + 1, "código de barras", "códigos de barras") : `EAN ${produto.codigo_barras}`) : null),
          el("h2", {}, produto.nome),
          el("p", {}, descricaoEmbalagem(produto)),
        ),
        el("button", { class: "botao-icone", ariaLabel: "Fechar", title: "Fechar (Esc)", onclick: voltarParaBusca }, icone("fechar")),
      ),
      produto.observacao ? el("div", { class: "produto-observacao" }, produto.observacao) : null,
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

// Quem está atendendo este orçamento: quem entrou em Vendas, ou quem assumiu em "trocar".
const CHAVE_ATENDENTE = "atendente-do-orcamento";
let atendente = null;
try { atendente = JSON.parse(localStorage.getItem(CHAVE_ATENDENTE)); } catch { /* começa sem */ }

// Orçamento já enviado que voltou para mudar (meus.js): { uid, codigo, versao, impresso }
const CHAVE_CORRECAO = "orcamento-em-correcao";
let corrigindo = null;
try { corrigindo = JSON.parse(localStorage.getItem(CHAVE_CORRECAO)); } catch { /* começa sem */ }

async function garantirAtendente({ trocar = false } = {}) {
  if (atendente && !trocar) return true;
  if (vendaDireta && !trocar) return true;
  const novo = trocar ? await trocarVendedor() : vendedorDaqui() || (await pedirEntrada());
  if (!novo) return false;
  atendente = novo;
  vendaDireta = false;
  if (desconto && desconto.proprio) desconto = null;      // era o desconto de outra pessoa
  salvarCarrinho();
  return true;
}

function desenharAtendente() {
  const caixa = document.getElementById("atendente-orcamento");
  const aviso1 = document.getElementById("correcao-orcamento");
  aviso1.hidden = !corrigindo;
  if (corrigindo) substituir(aviso1, el("strong", {}, `Corrigindo o ${corrigindo.codigo}. `), `${textoDaCorrecao(corrigindo)} `, el("button", { type: "button", class: "botao-link", onclick: esvaziarOrcamento }, "Desistir da correção"));
  caixa.hidden = Boolean(corrigindo) || (!atendente && !vendaDireta);
  if (caixa.hidden) return;
  substituir(caixa, el("span", {}, atendente ? `Atendente: ${atendente.nome}` : "Venda direta no caixa"),
    el("button", { type: "button", class: "botao-link", onclick: () => garantirAtendente({ trocar: true }) }, atendente ? "trocar" : "pôr vendedor"));
}

// Orçamento gerado ou apagado: o próximo é de quem está em Vendas.
function esvaziarOrcamento() {
  carrinho = [];
  desconto = null;
  atendente = null;
  if (corrigindo) { document.getElementById("cliente").value = ""; document.getElementById("observacao").value = ""; }
  corrigindo = null;
  vendaDireta = caixaSoRecebe();
  salvarCarrinho();
}

function salvarCarrinho() {
  try {
    localStorage.setItem(CHAVE_ATENDENTE, JSON.stringify(atendente));
    localStorage.setItem(CHAVE_CARRINHO, JSON.stringify(carrinho));
    localStorage.setItem(CHAVE_CORRECAO, JSON.stringify(corrigindo));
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
  desenharAtendente();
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

  conferirDesconto();
  const subtotal = subtotalDoCarrinho();
  desenharContas(subtotal);
  document.getElementById("total-orcamento").textContent = formatarReais(subtotal - centavosDoDesconto(subtotal));
  const direta = vendaDireta && !atendente;
  document.body.dataset.direta = direta ? "sim" : "";
  desenharDiretaEmAndamento();
  document.getElementById("titulo-orcamento").textContent = direta ? "Venda direta" : corrigindo ? "Corrigir orçamento" : "Orçamento";
  // no telefone o orçamento fica embaixo da busca: este botão leva até ele
  const ver = document.getElementById("ver-orcamento");
  ver.hidden = carrinho.length === 0;
  ver.textContent = `Ver orçamento · ${plural(carrinho.length, "item", "itens")} · ${formatarReais(subtotal - centavosDoDesconto(subtotal))}`;
  document.getElementById("botao-gerar").disabled = carrinho.length === 0;
  document.getElementById("botao-gerar").textContent = direta ? "Receber" : corrigindo ? "Mandar corrigido para o caixa" : "Enviar para o caixa";
  document.getElementById("botao-galpao").textContent = corrigindo ? "Mandar corrigido para o galpão" : "Enviar para o galpão primeiro";
  document.getElementById("botao-receber-ja").disabled = carrinho.length === 0;
  document.getElementById("botao-receber-ja").hidden = direta || Boolean(corrigindo) || !podeReceberAqui();
  document.getElementById("botao-galpao").disabled = carrinho.length === 0;
  document.getElementById("botao-galpao").hidden = direta;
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

// =====================================================================
// 6. DESCONTO ESPECIAL (até o limite de quem atende; acima dele, código e senha da chefia)
// =====================================================================
// O desconto vale para o total do orçamento. Cada pessoa tem um limite (%) definido pelo
// proprietário em Configurações. A autorização vale para UM orçamento e por 10 minutos.

let desconto = null;   // { tipo: "percentual"|"valor", valor, motivo, autorizacao, nome, descontoMaximo, proprio }

function subtotalDoCarrinho() {
  return carrinho.reduce((soma, item) => soma + item.precoCentavos * item.quantidade, 0);
}

function centavosDoDesconto(subtotal, d = desconto) {
  if (!d || subtotal <= 0) return 0;
  return d.tipo === "percentual" ? Math.round((subtotal * d.valor) / 100) : Math.round(d.valor * 100);
}

// O carrinho mudou: o desconto continua valendo? (limite da pessoa e não passar do total)
function conferirDesconto() {
  if (!desconto) return;
  const subtotal = subtotalDoCarrinho();
  const centavos = centavosDoDesconto(subtotal);
  const percentual = subtotal > 0 ? (centavos / subtotal) * 100 : 0;
  if (subtotal === 0 || centavos >= subtotal || percentual > desconto.descontoMaximo + 1e-9) {
    desconto = null;
    if (subtotal > 0) aviso("O desconto foi retirado porque o orçamento mudou e ele passou do limite. Aplique de novo.", true);
  }
}

function abrirDesconto() {
  const subtotal = subtotalDoCarrinho();
  if (subtotal === 0) {
    aviso("Adicione itens antes de dar desconto.", true);
    return;
  }
  let tipo = "percentual";
  const campoValor = el("input", { class: "campo campo-dinheiro", type: "text", inputMode: "decimal", placeholder: "10" });
  const campoMotivo = el("input", { class: "campo", type: "text", maxLength: 200, placeholder: "Ex.: cliente antigo, compra grande" });
  const credenciais = camposCredenciais();
  const limite = atendente ? atendente.descontoProprio : 0;
  const chefia = [el("h3", { class: "c6 subtitulo-form" }, "Código e senha do patrão"), ...credenciais.campos];
  const cabeNoLimite = (d) => limite > 0 && d.percentual <= limite + 1e-9;
  const previa = el("div", { class: "mensagem info" });
  const rotuloValor = el("span", {}, "Desconto (%)");

  function lerDesconto() {
    const valor = lerReais(campoValor.value);
    if (valor === null) throw new Error("Digite o valor do desconto.");
    const d = { tipo, valor };
    const centavos = centavosDoDesconto(subtotal, d);
    if (centavos <= 0) throw new Error("O desconto ficou em R$ 0,00.");
    if (centavos >= subtotal) throw new Error("O desconto não pode ser igual ou maior que o total.");
    return { ...d, centavos, percentual: (centavos / subtotal) * 100 };
  }

  function atualizarPrevia() {
    rotuloValor.textContent = tipo === "percentual" ? "Desconto (%)" : "Desconto (R$)";
    campoValor.placeholder = tipo === "percentual" ? "10" : "25,00";
    let proprio = limite > 0;            // enquanto não digita, não assusta com a senha
    try {
      const d = lerDesconto();
      proprio = cabeNoLimite(d);
      previa.className = "mensagem info";
      previa.textContent = `Subtotal ${formatarReais(subtotal)} − ${formatarReais(d.centavos)} (${d.percentual.toFixed(2).replace(".", ",")}%) = ${formatarReais(subtotal - d.centavos)}`;
    } catch (erro) {
      previa.className = "mensagem info";
      previa.textContent = campoValor.value.trim() ? erro.message : `Subtotal do orçamento: ${formatarReais(subtotal)}`;
    }
    chefia.forEach((c) => { c.hidden = proprio; });
  }
  campoValor.addEventListener("input", atualizarPrevia);

  abrirModal({
    titulo: "Desconto especial",
    descricao: limite > 0 ? `${atendente.nome} pode dar até ${String(limite).replace(".", ",")}%. Acima disso, o patrão autoriza.` : "O patrão autoriza com o código e a senha dele.",
    corpo: el("div", { class: "formulario" },
      el("div", { class: "grade" },
        el("div", { class: "rotulo c6" }, el("span", {}, "Tipo"),
          segmentado([{ valor: "percentual", texto: "Porcentagem (%)" }, { valor: "valor", texto: "Valor (R$)" }], tipo,
            (v) => { tipo = v; atualizarPrevia(); campoValor.focus(); })),
        el("label", { class: "rotulo c2" }, rotuloValor, campoValor),
        rotulo("Motivo (opcional)", campoMotivo, { classe: "c4" }),
        el("div", { class: "c6" }, previa),
        chefia),
    ),
    acoes: [
      { texto: "Cancelar" },
      {
        texto: "Aplicar desconto", principal: true, textoEsperando: "Conferindo…",
        aoClicar: async (modal) => {
          const d = lerDesconto();
          if (cabeNoLimite(d)) {
            desconto = { tipo: d.tipo, valor: d.valor, motivo: campoMotivo.value.trim(), autorizacao: null, proprio: true, nome: atendente.nome, descontoMaximo: limite };
            modal.fechar();
            desenharOrcamento();
            aviso("Desconto aplicado.");
            return;
          }
          const autorizacao = await window.loja.autorizarDesconto({ ...credenciais.ler(), percentual: d.percentual });
          desconto = {
            tipo: d.tipo, valor: d.valor, motivo: campoMotivo.value.trim(),
            autorizacao: autorizacao.id, nome: `${autorizacao.nome} (cód. ${autorizacao.codigo})`, descontoMaximo: autorizacao.descontoMaximo,
          };
          modal.fechar();
          desenharOrcamento();
          aviso(`Desconto autorizado por ${autorizacao.nome} (${autorizacao.cargo}).`);
        },
      },
    ],
  });
  atualizarPrevia();
}

function tirarDesconto() {
  desconto = null;
  desenharOrcamento();
}

// Linhas de subtotal / desconto acima do total
function desenharContas(subtotal) {
  const contas = document.getElementById("contas");
  if (carrinho.length === 0) {
    contas.replaceChildren();
    return;
  }
  if (!desconto) {
    contas.replaceChildren(
      el("button", { type: "button", class: "botao-texto", onclick: abrirDesconto }, icone("etiqueta"), "Aplicar desconto especial"));
    return;
  }
  const centavos = centavosDoDesconto(subtotal);
  const como = desconto.tipo === "percentual" ? `${String(desconto.valor).replace(".", ",")}%` : "valor fixo";
  contas.replaceChildren(
    el("div", { class: "conta" }, el("span", {}, "Subtotal"), el("span", {}, formatarReais(subtotal))),
    el("div", { class: "conta desconto" },
      el("span", {}, `Desconto (${como})`,
        el("small", {}, `Autorizado por ${desconto.nome}${desconto.motivo ? ` · ${desconto.motivo}` : ""} · `,
          el("button", { type: "button", class: "botao-link", onclick: tirarDesconto }, "tirar"))),
      el("span", {}, `− ${formatarReais(centavos)}`)),
  );
}

// =====================================================================
// 7. GERAR O ORÇAMENTO E IMPRIMIR
// =====================================================================

// paraGalpao: o vendedor escolhe entre mandar direto para o caixa ou separar no galpão primeiro
// naHora: o vendedor mesmo recebe, sem passar pelo caixa (venda direta no nome dele)
async function gerarOrcamento(paraGalpao, naHora = false) {
  const botoes = ["botao-gerar", "botao-galpao", "botao-receber-ja"].map((id) => document.getElementById(id));
  const campoCliente = document.getElementById("cliente");
  const campoObservacao = document.getElementById("observacao");
  botoes.forEach((b) => { b.disabled = true; });

  try {
    if (!(await garantirAtendente())) return;
    if (naHora && !(await conferirCaixaDaqui())) return;
    const pedido = {
      direta: naHora,
      atendente: atendente && atendente.codigo,
      vendaDireta: !atendente && vendaDireta,
      cliente: campoCliente.value,
      observacao: campoObservacao.value,
      galpao: paraGalpao,
      itens: carrinho.map((item) => ({
        codigo: item.codigo,
        modalidade: item.modalidade,
        quantidade: item.quantidade,
      })),
      desconto: desconto
        ? { tipo: desconto.tipo, valor: desconto.valor, motivo: desconto.motivo, autorizacao: desconto.autorizacao, manter: desconto.manter }
        : null,
    };
    if (corrigindo) {
      const pronto = await window.loja.corrigirOrcamento(corrigindo.uid, { ...pedido, versao: corrigindo.versao });
      esvaziarOrcamento();
      document.getElementById("resultado-orcamento").replaceChildren(el("div", { class: "sucesso" }, el("p", {}, avisoDeCorrigido(pronto))));
      return;
    }
    const orcamento = await window.loja.criarOrcamento(pedido);

    const receberJa = vendaDireta || caixaSoRecebe();
    campoCliente.value = "";
    campoObservacao.value = "";
    esvaziarOrcamento();
    if (naHora) {
      document.getElementById("resultado-orcamento").replaceChildren(el("div", { class: "sucesso" }, el("p", {}, el("strong", {}, `Venda direta ${orcamento.codigo}`), ` · total ${formatarReais(orcamento.total_centavos)}`), el("p", { class: "fraco pequeno" }, "Se não receber agora, ela fica em Meus orçamentos.")));
      await receberOrcamento({ uid: orcamento.uid, orcamento, situacao: "esperando" });
      return;
    }
    if (receberJa) {
      document.getElementById("resultado-orcamento").replaceChildren();
      await receberNaHora(orcamento);
      return;
    }

    document.getElementById("resultado-orcamento").replaceChildren(
      el("div", { class: "sucesso" },
        el("p", {}, el("strong", {}, `Orçamento ${orcamento.codigo} gerado`),
          ` · total ${formatarReais(orcamento.total_centavos)}`),
        el("p", { class: "fraco pequeno" }, `Atendido por ${orcamento.atendente.nome} (cód. ${orcamento.atendente.codigo}). ${orcamento.galpao ? "Foi para o galpão separar." : "Foi para o caixa."}`),
      ),
    );
  } catch (erro) {
    const mensagem = erroDoPrograma(erro);
    if (/autorização do desconto venceu/i.test(mensagem)) {
      desconto = null;
      desenharOrcamento();
    }
    aviso(mensagem, true);
  } finally {
    botoes.forEach((b) => { b.disabled = carrinho.length === 0; });
  }
}

// Preferências da impressão (carregadas no início e atualizadas em Configurações)
let preferenciasTela = { impressoraCupom: "", imprimirAoGerar: true };

// Enviar para o caixa ou para o galpão não imprime nada. A nota sai na hora de receber, se a pessoa disser que sim (caixa.js).
// O PDF só é feito pelo Histórico.
async function imprimirNota(uid) {
  try { await window.loja.imprimirDoCaixa(uid); aviso("Nota impressa."); } catch (erro) { aviso(`A nota não imprimiu: ${erroDoPrograma(erro)}`, true); }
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

// a nota em PDF de um pedido: baixa no telefone, abre no computador
function botaoNota(uid, conteudo = "Nota") {
  const botao = el("button", { type: "button", class: "botao-link" }, conteudo);
  botao.addEventListener("click", async () => {
    botao.disabled = true;
    try { await window.loja.abrirNota(uid); } catch (erro) { aviso(erroDoPrograma(erro), true); } finally { botao.disabled = false; }
  });
  return botao;
}

function botaoImprimir(id, classe, conteudo) {
  if (NO_TELEFONE) return null;
  const botao = el("button", { type: "button", class: classe }, conteudo);
  botao.addEventListener("click", async () => {
    botao.disabled = true;
    try {
      const resultado = await window.loja.imprimir(id);
      if (resultado && resultado.termica) aviso(`Impresso: ${resultado.cupons.join(" + ").toLowerCase()}.`);
    } catch (erro) {
      aviso(erroDoPrograma(erro), true);
    } finally {
      botao.disabled = false;
    }
  });
  return botao;
}

async function limparOrcamento() {
  if (carrinho.length === 0) return;
  const ok = await confirmarAcao({ titulo: "Limpar o orçamento?", descricao: "Todos os itens deste orçamento serão apagados.", botao: "Limpar", perigo: true });
  if (!ok) return;
  document.getElementById("resultado-orcamento").replaceChildren();
  esvaziarOrcamento();
}

// =====================================================================
// 8. HISTÓRICO (orçamentos deste computador)
// =====================================================================

function linhaVazia(colunas, texto) {
  return el("tr", { class: "tabela-vazia" }, el("td", { colSpan: colunas }, texto));
}

// orçamentos marcados para apagar (caixinhas do Histórico)
let historicoMarcados = new Set();
let historicoIds = [];

function atualizarMarcados() {
  document.getElementById("botao-apagar-selecionados").disabled = historicoMarcados.size === 0;
  document.getElementById("botao-apagar-selecionados").textContent =
    historicoMarcados.size ? `Apagar ${plural(historicoMarcados.size, "selecionado", "selecionados")}` : "Apagar selecionados";
  const todos = document.getElementById("marcar-todos");
  todos.checked = historicoIds.length > 0 && historicoMarcados.size === historicoIds.length;
  todos.indeterminate = historicoMarcados.size > 0 && historicoMarcados.size < historicoIds.length;
}

function marcarTodosDoHistorico(marcar) {
  historicoMarcados = marcar ? new Set(historicoIds) : new Set();
  document.querySelectorAll("#tabela-orcamentos input[type=checkbox]").forEach((c) => { c.checked = marcar; });
  atualizarMarcados();
}

// Apagar do histórico: só o proprietário, com código + senha na hora. ids = lista ou "todos".
async function apagarDoHistorico(ids) {
  const quantos = ids === "todos" ? historicoIds.length : ids.length;
  if (quantos === 0) { aviso("O histórico já está vazio."); return; }
  const resultado = await pedirCredenciais({
    titulo: ids === "todos" ? "Apagar todo o histórico?" : `Apagar ${plural(quantos, "orçamento", "orçamentos")}?`,
    descricao: `${ids === "todos" ? "Todos os orçamentos e pedidos deste computador" : plural(quantos, "orçamento/pedido marcado", "orçamentos/pedidos marcados")} somem do Histórico e não dá para desfazer. Os PDFs já salvos em Documentos continuam lá. Só proprietário: digite o código e a senha.`,
    botao: "Apagar",
    confirmar: (credenciais) => window.loja.apagarOrcamentos(ids, credenciais),
  });
  if (!resultado) return;
  historicoMarcados = new Set();
  aviso(`${plural(resultado.apagados, "orçamento apagado", "orçamentos apagados")} do histórico.`);
  carregarHistorico();
}

function situacaoNoCaixa({ caixa }) {
  if (!caixa) return el("span", { class: "fraco" }, "—");      // feito antes de existir a aba Caixa
  if (caixa.situacao === "recebido") return el("span", { class: "etiqueta ok" }, `Pago em ${{ pix: "Pix", dinheiro: "dinheiro", cartao: "cartão" }[caixa.recebimento.pagamento]}`);
  return caixa.situacao === "cancelado" ? el("span", { class: "etiqueta" }, "Não levou") : el("span", { class: "etiqueta alerta" }, "Esperando");
}

async function carregarHistorico() {
  const orcamentos = await window.loja.listarOrcamentos();
  historicoIds = orcamentos.map((o) => o.id);
  historicoMarcados = new Set([...historicoMarcados].filter((id) => historicoIds.includes(id)));
  atualizarMarcados();
  document.getElementById("tabela-orcamentos").replaceChildren(
    ...(orcamentos.length === 0
      ? [linhaVazia(11, "Nenhum orçamento ainda.")]
      : orcamentos.map((o) =>
          el("tr", {},
            el("td", { class: "coluna-marcar" }, el("input", {
              type: "checkbox", checked: historicoMarcados.has(o.id), "aria-label": `Marcar o nº ${o.id}`,
              onchange: (e) => { if (e.target.checked) historicoMarcados.add(o.id); else historicoMarcados.delete(o.id); atualizarMarcados(); },
            })),
            el("td", {}, el("strong", {}, o.codigo || `#${o.id}`), o.codigo ? el("span", { class: "fraco" }, ` nº ${o.id}`) : null),
            el("td", {}, o.tipo === "televenda"
              ? el("span", { class: "etiqueta destaque" }, "Entrega")
              : el("span", { class: "etiqueta" }, o.direta || (o.atendente && o.atendente.codigo === "CAIXA") ? "Venda direta" : "Orçamento")),
            el("td", { class: "fraco" }, formatarData(o.criado_em)),
            el("td", {}, o.cliente || el("span", { class: "fraco" }, "—")),
            el("td", {}, o.atendente ? `${o.atendente.nome} (${o.atendente.codigo})` : el("span", { class: "fraco" }, "—")),
            el("td", { class: "num" }, o.itens.length),
            el("td", {}, o.desconto
              ? el("span", { class: "etiqueta destaque", title: o.desconto.motivo || "" },
                  `− ${formatarReais(o.desconto.centavos)} · ${o.desconto.autorizado_por}`)
              : el("span", { class: "fraco" }, "—")),
            el("td", { class: "num" }, el("strong", {}, formatarReais(o.total_centavos))),
            el("td", {}, situacaoNoCaixa(o)),
            el("td", { class: "num" },
              botaoPdf(o.id, "botao-link", "PDF"),
              NO_TELEFONE ? null : " · ",
              botaoImprimir(o.id, "botao-link", "Imprimir")),
          ))),
  );
}
