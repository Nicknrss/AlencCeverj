"use strict";

// Aba Produtos: lista o catálogo inteiro (inclusive inativos) e cadastra, edita ou exclui produtos.
//
// RASCUNHO: cada cadastro/edição/exclusão vai para a lista de PENDENTES ("a adicionar", "a editar",
// "a excluir"). Nada vai para o GitHub até clicar em "Salvar no GitHub", que pede código + senha
// (só Proprietário e Administrativo) e manda tudo num commit só. Depois de salvar, a próxima vez pede
// a senha de novo. Sair da aba ou fechar o programa com pendentes → o programa avisa.

const TIPOS_PADRAO = ["Fardo", "Caixa", "Pack", "Display", "Pacote", "Pote", "Cartela"];
const POR_PAGINA = 100;
let paginaProdutos = 1;

// ---------- pendentes (rascunho) ----------
// { acao: "adicionar" | "editar" | "excluir", codigo, produto (adicionar/editar), nome }
let pendentes = [];

function pendenteDe(codigo) {
  return pendentes.find((p) => p.codigo === codigo) || null;
}

function temPendentes() {
  return pendentes.length > 0;
}

function registrarAlteracao(alteracao) {
  const anterior = pendenteDe(alteracao.codigo);
  if (anterior && anterior.acao === "adicionar" && alteracao.acao === "editar") alteracao.acao = "adicionar";
  if (anterior && anterior.acao === "adicionar" && alteracao.acao === "excluir") {
    pendentes = pendentes.filter((p) => p !== anterior);   // excluir algo que nem foi salvo = só esquecer
  } else {
    pendentes = [...pendentes.filter((p) => p.codigo !== alteracao.codigo), alteracao];
  }
  atualizarPendentes();
}

function desfazerAlteracao(codigo) {
  pendentes = pendentes.filter((p) => p.codigo !== codigo);
  atualizarPendentes();
}

function atualizarPendentes() {
  const contador = document.getElementById("contador-pendentes");
  contador.hidden = pendentes.length === 0;
  contador.textContent = pendentes.length;
  desenharPendentes();
  desenharTabelaProdutos();
}

const ROTULOS_PENDENTES = { adicionar: ["destaque", "A adicionar"], editar: ["alerta", "A editar"], excluir: ["perigo", "A excluir"] };

function desenharPendentes() {
  const caixa = document.getElementById("pendentes-produtos");
  if (pendentes.length === 0) { caixa.replaceChildren(); return; }
  substituir(caixa, el("section", { class: "cartao cartao-pendentes" },
    el("div", { class: "cartao-titulo" },
      icone("lapis"), `${plural(pendentes.length, "alteração não salva", "alterações não salvas")}`,
      el("span", { class: "fraco" }, "Só vão para o GitHub ao salvar."),
      el("div", { class: "acoes" },
        el("button", { type: "button", class: "botao botao-secundario", onclick: descartarPendentes }, "Descartar tudo"),
        el("button", { type: "button", class: "botao botao-principal", onclick: salvarPendentes }, icone("certo"), `Salvar ${pendentes.length} no GitHub`))),
    el("ul", { class: "lista-pendentes" }, pendentes.map((p) => {
      const [cor, texto] = ROTULOS_PENDENTES[p.acao];
      return el("li", {},
        el("span", { class: `etiqueta ${cor}` }, texto),
        el("span", { class: "fraco" }, p.codigo),
        el("span", {}, p.nome),
        el("button", { type: "button", class: "botao-link", onclick: () => desfazerAlteracao(p.codigo) }, "desfazer"));
    }))));
}

async function descartarPendentes() {
  const ok = await confirmarAcao({ titulo: "Descartar as alterações?", descricao: `${plural(pendentes.length, "alteração não salva será perdida", "alterações não salvas serão perdidas")}.`, botao: "Descartar", perigo: true });
  if (!ok) return false;
  pendentes = [];
  atualizarPendentes();
  return true;
}

async function salvarPendentes() {
  if (pendentes.length === 0) return;
  const alteracoes = pendentes.map((p) => (p.acao === "excluir" ? { acao: "excluir", codigo: p.codigo } : { acao: p.acao, produto: p.produto }));
  const resultado = await pedirCredenciais({
    titulo: `Salvar ${plural(pendentes.length, "alteração", "alterações")} no GitHub`,
    descricao: "Só Proprietário e Administrativo. Depois de salvar, a próxima alteração pede a senha de novo.",
    botao: "Salvar no GitHub",
    confirmar: (credenciais) => window.loja.salvarAlteracoes(alteracoes, credenciais),
  });
  if (!resultado) return;
  pendentes = [];
  atualizarPendentes();
  const r = resultado.resumo;
  const partes = [];
  if (r.adicionados.length) partes.push(plural(r.adicionados.length, "cadastrado", "cadastrados"));
  if (r.editados.length) partes.push(plural(r.editados.length, "alterado", "alterados"));
  if (r.excluidos.length) partes.push(plural(r.excluidos.length, "excluído", "excluídos"));
  aviso(`Salvo no GitHub: ${partes.join(", ")}.`);
}

// Antes de sair da aba Produtos: avisa se há pendentes. Devolve true se pode sair.
async function podeSairDeProdutos() {
  if (!temPendentes()) return true;
  return new Promise((resolver) => {
    let escolha = false;
    abrirModal({
      titulo: "Alterações não salvas",
      descricao: `Você tem ${plural(pendentes.length, "alteração", "alterações")} de produtos que ainda não foram para o GitHub.`,
      corpo: null,
      acoes: [
        { texto: "Descartar e sair", classe: "botao-perigo", aoClicar: (m) => { pendentes = []; atualizarPendentes(); escolha = true; m.fechar(); } },
        { texto: "Sair e deixar pendentes", aoClicar: (m) => { escolha = true; m.fechar(); } },
        { texto: "Voltar e salvar", principal: true, aoClicar: (m) => { m.fechar(); } },
      ],
      aoFechar: () => resolver(escolha),
    });
  });
}

// Lista da tabela: catálogo + o que está pendente (novos aparecem; editados mostram a versão nova)
function produtosComPendentes() {
  const lista = catalogoBruto.produtos.map((p) => {
    const pend = pendenteDe(p.codigo);
    if (!pend) return p;
    return pend.acao === "excluir" ? { ...p, _pendente: "excluir" } : { ...pend.produto, _pendente: "editar" };
  });
  for (const p of pendentes) if (p.acao === "adicionar") lista.push({ ...p.produto, _pendente: "adicionar" });
  return lista.sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));
}

function centavosDe(reais) {
  return reais === null || reais === undefined ? null : Math.round(reais * 100);
}

function proximoCodigoDaTela() {
  const maior = [...(catalogoBruto ? catalogoBruto.produtos : []), ...pendentes]
    .reduce((m, p) => (/^\d+$/.test(p.codigo) ? Math.max(m, Number(p.codigo)) : m), 0);
  return String(maior + 1).padStart(4, "0");
}

function listaUnica(valores) {
  return [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

// mesma regra do catalogo.js: embalagem comércio ÷ quantidade, meio centavo para cima
function unidadeComercioDaTela(embalagemComercio, quantidade) {
  const centavos = Math.round(embalagemComercio * 100);
  return Math.floor((2 * centavos + quantidade) / (2 * quantidade)) / 100;
}

// ---------- lista ----------

function preencherFiltroCategorias() {
  const select = document.getElementById("filtro-categoria");
  const atual = select.value;
  const categorias = listaUnica((catalogoBruto ? catalogoBruto.produtos : []).map((p) => p.categoria));
  select.replaceChildren(el("option", { value: "" }, "Todas as categorias"), ...categorias.map((c) => el("option", { value: c }, c)));
  select.value = categorias.includes(atual) ? atual : "";
}

function desenharTabelaProdutos() {
  if (!catalogoBruto) return;
  const texto = normalizar(document.getElementById("filtro-produtos").value).split(/\s+/).filter(Boolean);
  const categoria = document.getElementById("filtro-categoria").value;
  const inativos = document.getElementById("filtro-inativos").checked;

  const lista = produtosComPendentes().filter((p) => {
    if (!inativos && !p.ativo && !p._pendente) return false;
    if (categoria && p.categoria !== categoria) return false;
    const chave = normalizar(`${p.codigo} ${p.nome} ${p.marca || ""} ${p.categoria} ${codigosDoProduto(p).join(" ")}`);
    return texto.every((palavra) => chave.includes(palavra));
  });

  document.getElementById("contagem-produtos").textContent = plural(lista.length, "produto", "produtos");
  const corpo = document.getElementById("tabela-produtos");
  const paginacao = document.getElementById("paginacao-produtos");
  if (lista.length === 0) {
    const procurado = document.getElementById("filtro-produtos").value;
    corpo.replaceChildren(el("tr", { class: "tabela-vazia" }, el("td", { colSpan: 9 }, el("p", {}, "Nenhum produto encontrado."),
      cadastrarAgora(procurado, () => abrirEditorProduto(null, eCodigoDeBarras(procurado) ? { codigoBarras: procurado.trim() } : { nome: nomeBonito(procurado) })))));
    paginacao.replaceChildren();
    return;
  }

  // páginas de 100 produtos, até o total
  const paginas = Math.ceil(lista.length / POR_PAGINA);
  paginaProdutos = Math.min(Math.max(1, paginaProdutos), paginas);
  const inicio = (paginaProdutos - 1) * POR_PAGINA;
  const daPagina = lista.slice(inicio, inicio + POR_PAGINA);
  substituir(corpo, daPagina.map(linhaProduto));

  const irPara = (pagina) => {
    paginaProdutos = pagina;
    desenharTabelaProdutos();
    document.querySelector(".tabela-produtos").scrollTop = 0;
  };
  const botao = (texto, pagina, desligado) =>
    el("button", { type: "button", class: "botao botao-secundario", disabled: desligado, onclick: () => irPara(pagina) }, texto);
  substituir(paginacao,
    el("span", { class: "fraco" }, `Mostrando ${inicio + 1}–${inicio + daPagina.length} de ${lista.length}`),
    botao("« Primeira", 1, paginaProdutos === 1),
    botao("‹ Anterior", paginaProdutos - 1, paginaProdutos === 1),
    el("span", { class: "pagina-atual" }, `Página ${paginaProdutos} de ${paginas}`),
    botao("Próxima ›", paginaProdutos + 1, paginaProdutos === paginas),
    botao("Última »", paginas, paginaProdutos === paginas));
}

// filtro mudou: volta para a página 1
function filtrarProdutos() {
  paginaProdutos = 1;
  desenharTabelaProdutos();
}

function linhaProduto(p) {
  const preco = (valor) => el("td", { class: "num" }, valor === null ? el("span", { class: "fraco" }, "—") : formatarReais(centavosDe(valor)));
  const detalhes = [p.marca, p.volume].filter(Boolean).join(" · ");
  const [cor, texto] = p._pendente ? ROTULOS_PENDENTES[p._pendente] : [];
  return el("tr", { class: `clicavel${p.ativo ? "" : " inativo"}${p._pendente ? ` pendente-${p._pendente}` : ""}`, onclick: () => abrirEditorProduto(p), title: "Clique para editar" },
    el("td", { class: "fraco" }, p.codigo),
    el("td", { class: "nome-produto" }, p.nome, detalhes ? el("small", {}, detalhes) : null),
    el("td", {}, el("span", { class: "etiqueta" }, p.categoria)),
    el("td", { class: "fraco" }, p.embalagem ? `${p.embalagem.tipo} c/ ${p.embalagem.quantidade}` : "Só unidade"),
    preco(p.precos.unidade),
    preco(p.precos.embalagem),
    preco(p.precos.embalagem_comercio),
    preco(p.precos.unidade_comercio),
    el("td", {}, p._pendente ? el("span", { class: `etiqueta ${cor}` }, texto) : null, p.ativo ? null : el("span", { class: "etiqueta" }, "Inativo")),
  );
}

// chamado pelo consulta.js sempre que o catálogo muda
function aoMudarCatalogoProdutos() {
  preencherFiltroCategorias();
  if (document.body.dataset.tela === "produtos") desenharTabelaProdutos();
}

function abrirTelaProdutos() {
  preencherFiltroCategorias();
  desenharTabelaProdutos();
  document.getElementById("filtro-produtos").focus();
}

// ---------- cadastro / edição ----------

// Vários códigos de barras num cadastro só: cada um lido (ou digitado + Enter) vira uma etiqueta.
function campoDeCodigos(iniciais) {
  let codigos = [...iniciais];
  const campo = el("input", { class: "campo", type: "text", autocomplete: "off", inputMode: "numeric", maxLength: 14, placeholder: "Bipe ou digite e aperte Enter" });
  const lista = el("div", { class: "codigos-lidos" });
  const desenhar = () => substituir(lista, codigos.map((codigo) => el("span", { class: "etiqueta" }, codigo,
    el("button", { type: "button", ariaLabel: `Tirar o código ${codigo}`, onclick: () => { codigos = codigos.filter((c) => c !== codigo); desenhar(); } }, "×"))));
  const guardar = () => {
    const lido = campo.value.replace(/\D/g, "");
    if (!lido) return;
    if (!eCodigoDeBarras(lido)) throw new Error("O código de barras precisa ter de 8 a 14 números.");
    if (!codigos.includes(lido)) codigos.push(lido);
    campo.value = "";
    desenhar();
  };
  const tentar = () => { try { guardar(); } catch (erro) { aviso(erro.message, true); } };
  campo.addEventListener("input", () => { campo.value = campo.value.replace(/\D/g, ""); });
  campo.addEventListener("keydown", (evento) => { if (evento.key === "Enter") { evento.preventDefault(); evento.stopPropagation(); tentar(); } });
  desenhar();
  return {
    elemento: el("div", { class: "campo-codigos" }, el("div", { class: "linha-codigo" }, campo, botaoLerCodigo((codigo) => { campo.value = codigo; tentar(); })), lista),
    valores() { guardar(); return codigos; },
  };
}

// modelo: produto parecido de onde copiar os dados. codigoBarras: o que foi bipado.
// aoSalvar(codigo): veio de uma venda; salva na hora, com senha, em vez de ir para os pendentes.
function abrirEditorProduto(existente, { modelo = null, nome = "", codigoBarras = "", aoSalvar = null } = {}) {
  const pendente = existente ? pendenteDe(existente.codigo) : null;
  // novo = ainda não está no GitHub (produto em branco ou "a adicionar" do rascunho)
  const novo = !existente || (pendente && pendente.acao === "adicionar");
  const emBranco = !existente;
  const base = (pendente && pendente.produto) || existente || (modelo && { ...modelo, ...(nome ? { nome, marca: "" } : {}), codigo: proximoCodigoDaTela(), codigo_barras: codigoBarras, outros_codigos: [], observacao: "", ativo: true }) || {
    codigo: proximoCodigoDaTela(), nome, categoria: "", ativo: true, codigo_barras: codigoBarras,
    embalagem: { tipo: "Fardo", quantidade: 12 },
    precos: { unidade: null, embalagem: null, embalagem_comercio: null, unidade_comercio: null },
  };
  let emEmbalagem = base.embalagem !== null;

  const produtos = catalogoBruto ? catalogoBruto.produtos : [];
  const idCategorias = "lista-categorias";
  const idTipos = "lista-tipos";
  const listaCategorias = el("datalist", { id: idCategorias }, listaUnica(produtos.map((p) => p.categoria)).map((c) => el("option", { value: c })));
  const listaTipos = el("datalist", { id: idTipos },
    listaUnica([...TIPOS_PADRAO, ...produtos.filter((p) => p.embalagem).map((p) => p.embalagem.tipo)]).map((t) => el("option", { value: t })));

  const campo = (props) => el("input", { class: "campo", type: "text", autocomplete: "off", ...props });
  const c = {
    codigo: campo({ value: base.codigo, readOnly: !emBranco, maxLength: 10 }),
    nome: campo({ value: base.nome, maxLength: 120, placeholder: "Ex.: Heineken Lata 350ml" }),
    marca: campo({ value: base.marca || "", maxLength: 60, placeholder: "Ex.: Heineken" }),
    volume: campo({ value: base.volume || "", maxLength: 30, placeholder: "Ex.: 350ml, 2L, 1kg" }),
    categoria: campo({ value: base.categoria, maxLength: 60, list: idCategorias, placeholder: "Escolha ou digite" }),
    codigosBarras: campoDeCodigos(codigosDoProduto(base)),
    tipo: campo({ value: base.embalagem ? base.embalagem.tipo : "Fardo", maxLength: 30, list: idTipos }),
    quantidade: campo({ value: base.embalagem ? base.embalagem.quantidade : 12, inputMode: "numeric", maxLength: 4 }),
    unidade: campo({ class: "campo campo-dinheiro", value: reaisParaCampo(base.precos.unidade), inputMode: "decimal", placeholder: "não vende" }),
    embalagem: campo({ class: "campo campo-dinheiro", value: reaisParaCampo(base.precos.embalagem), inputMode: "decimal", placeholder: "não vende" }),
    embalagemComercio: campo({ class: "campo campo-dinheiro", value: reaisParaCampo(base.precos.embalagem_comercio), inputMode: "decimal", placeholder: "não vende" }),
    unidadeComercio: campo({ class: "campo campo-dinheiro", value: reaisParaCampo(base.precos.unidade_comercio), inputMode: "decimal", placeholder: "não vende" }),
    observacao: el("textarea", { class: "campo", rows: 2, maxLength: 300, value: base.observacao || "", placeholder: "Aparece para quem consultar o produto (opcional)" }),
    ativo: el("input", { type: "checkbox", checked: base.ativo }),
  };
  c.quantidade.addEventListener("input", () => { c.quantidade.value = c.quantidade.value.replace(/\D/g, ""); });

  const rotuloEmbalagem = el("span", {}, "Embalagem");
  const rotuloEmbalagemComercio = el("span", {}, "Embalagem comércio");
  const dicaUnidadeComercio = el("span", { class: "dica" });
  const blocoEmbalagem = [
    rotulo("Tipo de embalagem", c.tipo, { classe: "c3", obrigatorio: true }),
    rotulo("Unidades na embalagem", c.quantidade, { classe: "c3", obrigatorio: true }),
  ];
  const campoEmbalagem = el("label", { class: "rotulo c3" }, rotuloEmbalagem, c.embalagem);
  const campoEmbalagemComercio = el("label", { class: "rotulo c3" }, rotuloEmbalagemComercio, c.embalagemComercio);

  // preço lido de um campo (null = não vende); erro marca o campo
  function preco(input) {
    input.classList.remove("erro");
    try {
      return lerReais(input.value);
    } catch (erro) {
      input.classList.add("erro");
      throw erro;
    }
  }

  function atualizarVenda() {
    blocoEmbalagem.forEach((b) => { b.hidden = !emEmbalagem; });
    campoEmbalagem.hidden = !emEmbalagem;
    campoEmbalagemComercio.hidden = !emEmbalagem;
    const tipo = c.tipo.value.trim() || "Embalagem";
    rotuloEmbalagem.textContent = tipo;
    rotuloEmbalagemComercio.textContent = `${tipo} comércio`;
    c.unidadeComercio.readOnly = emEmbalagem;
    if (!emEmbalagem) {
      dicaUnidadeComercio.textContent = "Preço de comércio da unidade (digite).";
      return;
    }
    // com embalagem, a unidade comércio é calculada sozinha (igual ao GitHub Actions)
    let calculada = null;
    try {
      const unidade = lerReais(c.unidade.value);
      const comercio = lerReais(c.embalagemComercio.value);
      const qtd = Number(c.quantidade.value);
      if (unidade !== null && comercio !== null && qtd >= 2) calculada = unidadeComercioDaTela(comercio, qtd);
    } catch { /* campo ainda incompleto */ }
    c.unidadeComercio.value = reaisParaCampo(calculada);
    dicaUnidadeComercio.textContent = calculada === null
      ? "Calculada sozinha. Precisa do preço da unidade e da embalagem comércio."
      : `Calculada sozinha: ${tipo.toLowerCase()} comércio ÷ ${c.quantidade.value}.`;
  }
  [c.unidade, c.embalagemComercio, c.quantidade, c.tipo].forEach((input) => input.addEventListener("input", atualizarVenda));

  function montarEntrada() {
    const [principal = "", ...outros] = c.codigosBarras.valores();
    const entrada = {
      codigo: c.codigo.value.trim(),
      nome: c.nome.value,
      marca: c.marca.value,
      volume: c.volume.value,
      categoria: c.categoria.value,
      codigo_barras: principal,
      outros_codigos: outros,
      observacao: c.observacao.value,
      ativo: c.ativo.checked,
      embalagem: emEmbalagem ? { tipo: c.tipo.value, quantidade: Number(c.quantidade.value) } : null,
      precos: {
        unidade: preco(c.unidade),
        embalagem: emEmbalagem ? preco(c.embalagem) : null,
        embalagem_comercio: emEmbalagem ? preco(c.embalagemComercio) : null,
        unidade_comercio: preco(c.unidadeComercio),
      },
    };
    if (!entrada.codigo) throw new Error("Digite o código.");
    if (!entrada.nome.trim()) throw new Error("Digite o nome do produto.");
    if (!entrada.categoria.trim()) throw new Error("Escolha ou digite a categoria.");
    if (emEmbalagem && (!entrada.embalagem.tipo.trim() || !(entrada.embalagem.quantidade >= 2))) {
      throw new Error("Diga o tipo de embalagem e quantas unidades vêm nela (2 ou mais).");
    }
    if (Object.values(entrada.precos).every((v) => v === null)) throw new Error("Digite pelo menos um preço.");
    for (const codigo of codigosDoProduto(entrada)) {
      const repetido = produtosComPendentes().find((p) => p.codigo !== entrada.codigo && p._pendente !== "excluir" && temCodigo(p, codigo));
      if (repetido) throw new Error(`O código de barras ${codigo} já é do produto ${repetido.codigo} ${repetido.nome}.`);
    }
    if (emBranco && (produtos.some((p) => p.codigo === entrada.codigo) || pendenteDe(entrada.codigo))) throw new Error(`O código ${entrada.codigo} já existe. Use outro.`);
    return entrada;
  }

  let venda;
  const corpo = el("div", { class: "formulario" },
    listaCategorias, listaTipos,
    el("section", { class: "secao-form" },
      el("h3", {}, "Identificação"),
      el("div", { class: "grade" },
        rotulo("Código", c.codigo, { classe: "c1", obrigatorio: true }),
        rotulo("Nome", c.nome, { classe: "c3", obrigatorio: true }),
        rotulo("Marca", c.marca, { classe: "c2" }),
        rotulo("Categoria", c.categoria, { classe: "c2", obrigatorio: true }),
        rotulo("Volume / tamanho", c.volume, { classe: "c2" }),
        el("div", { class: "rotulo c6" }, el("span", {}, "Códigos de barras"), c.codigosBarras.elemento,
          el("span", { class: "dica" }, "Pode ter vários, se o preço é o mesmo (os sabores, por exemplo). Use o código da unidade, não o do fardo: na venda direta, cada bipe soma 1 unidade.")))),
    modelo ? tabelaDeReferencia(modelo, (p) => {
      emEmbalagem = p.embalagem !== null;
      venda.querySelectorAll("button")[emEmbalagem ? 0 : 1].click();
      if (p.embalagem) { c.tipo.value = p.embalagem.tipo; c.quantidade.value = p.embalagem.quantidade; }
      c.unidade.value = reaisParaCampo(p.precos.unidade); c.embalagem.value = reaisParaCampo(p.precos.embalagem); c.embalagemComercio.value = reaisParaCampo(p.precos.embalagem_comercio); c.unidadeComercio.value = reaisParaCampo(p.precos.unidade_comercio);
      atualizarVenda();
      aviso(`Preços de ${p.nome} copiados. Ajuste se precisar.`);
    }) : null,
    el("section", { class: "secao-form" },
      el("h3", {}, "Como é vendido"),
      el("div", { class: "grade" },
        el("div", { class: "c6" },
          venda = segmentado([{ valor: true, texto: "Em embalagem (fardo, caixa…) e unidade" }, { valor: false, texto: "Só por unidade" }], emEmbalagem,
            (v) => { emEmbalagem = v; atualizarVenda(); })),
        blocoEmbalagem)),
    el("section", { class: "secao-form" },
      el("h3", {}, "Preços (R$)"),
      el("div", { class: "grade" },
        rotulo("Unidade", c.unidade, { classe: "c3", dica: "Deixe vazio se não vende." }),
        campoEmbalagem,
        campoEmbalagemComercio,
        el("label", { class: "rotulo c3" }, el("span", {}, "Unidade comércio"), c.unidadeComercio, dicaUnidadeComercio))),
    el("section", { class: "secao-form" },
      el("h3", {}, "Outros"),
      el("div", { class: "grade" },
        rotulo("Observação", c.observacao, { classe: "c6" }),
        el("div", { class: "c6" },
          el("label", { class: "interruptor" }, c.ativo, "Produto ativo (aparece na consulta)")))),
  );

  abrirModal({
    titulo: emBranco ? "Novo produto" : `Editar ${base.codigo}`,
    descricao: aoSalvar ? "Confira o nome e os preços. Para salvar, precisa da senha do proprietário ou do administrativo." : "A alteração vai para a lista de pendentes. Ela só vai para o GitHub quando você clicar em \"Salvar no GitHub\".",
    larga: true,
    corpo,
    acoes: [
      emBranco || (pendente && pendente.acao === "excluir") ? null : {
        texto: "Excluir produto", classe: "botao-perigo",
        aoClicar: async (modal) => {
          const ok = await confirmarAcao({
            titulo: `Excluir ${base.codigo} ${base.nome}?`,
            descricao: "Sai do catálogo de vez quando você salvar no GitHub. Se só quer esconder da consulta, desligue \"Produto ativo\".",
            botao: "Excluir", perigo: true,
          });
          if (!ok) return;
          registrarAlteracao({ acao: "excluir", codigo: base.codigo, nome: base.nome });
          modal.fechar();
          aviso(`${base.codigo} marcado para excluir. Falta salvar no GitHub.`);
        },
      },
      { texto: "Cancelar" },
      {
        texto: aoSalvar ? "Salvar produto" : emBranco ? "Adicionar à lista" : "Guardar alteração", principal: true,
        aoClicar: async (modal) => {
          const entrada = montarEntrada();
          const alteracao = { acao: novo ? "adicionar" : "editar", codigo: entrada.codigo, produto: entrada, nome: entrada.nome.trim() };
          if (aoSalvar) {
            if (modelo && normalizar(entrada.nome) === normalizar(modelo.nome)) throw new Error("Mude o nome: já existe um produto com este.");
            if (await salvarNaHora(alteracao)) { modal.fechar(); aoSalvar(entrada.codigo); }
            return;
          }
          registrarAlteracao(alteracao);
          modal.fechar();
          aviso(`${entrada.codigo} ${entrada.nome.trim()} na lista de pendentes. Falta salvar no GitHub.`);
        },
      },
    ].filter(Boolean),
  });
  atualizarVenda();
  if (!novo || modelo) c.nome.focus();
}
