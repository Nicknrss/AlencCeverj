"use strict";

// Aba Estoque: só a chefia. Entrada, saída e contagem, sempre com o nome de quem lançou. É guardado em unidades;
// aqui a pessoa digita fardos e unidades soltas. Por enquanto a venda não desconta nem é bloqueada.

const TIPOS_DE_LANCAMENTO = [{ valor: "entrada", texto: "Entrada" }, { valor: "saida", texto: "Saída" }, { valor: "contagem", texto: "Contagem" }];
const NOME_DO_LANCAMENTO = Object.fromEntries(TIPOS_DE_LANCAMENTO.map((t) => [t.valor, t.texto]));
const LINHAS_DO_ESTOQUE = 80;
let estoque = new Map();      // código → { quantidade, minimo }
let mostrarNoEstoque = LINHAS_DO_ESTOQUE;

function quantoTem(unidades, produto) {
  if (!produto || produto.so_unidade || unidades < produto.quantidade_embalagem) return plural(unidades, "unidade", "unidades");
  const tipo = produto.tipo_embalagem.toLowerCase();
  const soltas = unidades % produto.quantidade_embalagem;
  return `${plural(Math.floor(unidades / produto.quantidade_embalagem), tipo, `${tipo}s`)}${soltas ? ` e ${soltas} un.` : ""}`;
}

const acabando = (e) => Boolean(e) && (e.minimo === null ? e.quantidade === 0 : e.quantidade <= e.minimo);

async function abrirEstoque() {
  if (TEM_TECLADO) document.getElementById("estoque-busca").focus();
  try { estoque = new Map((await window.loja.listarEstoque()).map((e) => [e.codigo, e])); } catch (erro) {
    substituir(document.getElementById("estoque-lista"), el("p", { class: "mensagem erro" }, erroDoPrograma(erro)));
    return;
  }
  desenharEstoque();
}

function desenharEstoque() {
  const termo = document.getElementById("estoque-busca").value.trim();
  const mostrar = document.getElementById("estoque-mostrar").value;
  const achados = (termo ? filtrarCatalogo(termo) : catalogo).filter((p) => mostrar === "todos" || (mostrar === "contados" ? estoque.has(p.codigo) : acabando(estoque.get(p.codigo))));
  substituir(document.getElementById("estoque-lista"), achados.slice(0, mostrarNoEstoque).map(linhaDoEstoque),
    achados.length > mostrarNoEstoque ? el("div", { class: "estoque-linha" }, el("button", { type: "button", class: "botao-link", onclick: () => { mostrarNoEstoque += LINHAS_DO_ESTOQUE; desenharEstoque(); } }, `Mostrar mais (faltam ${achados.length - mostrarNoEstoque})`)) : null,
    achados.length ? null : el("div", { class: "vazio-pedidos nada-achado" }, el("p", { class: "fraco" }, mostrar === "acabando" ? "Nada acabando." : mostrar === "contados" ? "Nada lançado ainda." : "Nenhum produto encontrado."),
      mostrar === "todos" ? cadastrarAgora(termo, () => produtoNaoCadastrado(termo, lancarNoEstoque)) : null));
}

function linhaDoEstoque(p) {
  const e = estoque.get(p.codigo);
  return el("div", { class: "estoque-linha" },
    el("div", {}, el("strong", {}, p.nome), el("div", { class: "fraco pequeno" }, [p.codigo, p.volume, p.so_unidade ? "" : `${p.tipo_embalagem} com ${p.quantidade_embalagem}`].filter(Boolean).join(" · "))),
    el("div", { class: "estoque-quanto" }, e ? el("strong", {}, quantoTem(e.quantidade, p)) : el("span", { class: "fraco" }, "Não contado"), acabando(e) ? el("div", {}, el("span", { class: "etiqueta perigo" }, e.quantidade ? "Acabando" : "Acabou")) : null),
    el("div", { class: "estoque-acoes" }, el("button", { type: "button", class: "botao botao-secundario", onclick: () => lancarNoEstoque(p) }, "Lançar"),
      el("button", { type: "button", class: "botao-link", onclick: comAviso(() => detalhesDoEstoque(p)) }, "Histórico")));
}

function lancarNoEstoque(p) {
  const uid = crypto.getRandomValues(new Uint32Array(4)).join("-");      // a rede falhou e a pessoa clicou de novo: não soma duas vezes
  const atual = (estoque.get(p.codigo) || { quantidade: 0 }).quantidade;
  const numero = () => {
    const campo = el("input", { class: "campo", type: "text", inputMode: "numeric", autocomplete: "off", maxLength: 6, placeholder: "0" });
    campo.addEventListener("input", () => { campo.value = campo.value.replace(/\D/g, ""); atualizar(); });
    return campo;
  };
  let tipo = estoque.has(p.codigo) ? "entrada" : "contagem";
  const fardos = numero();
  const soltas = numero();
  const motivo = el("input", { class: "campo", type: "text", maxLength: 120, autocomplete: "off", placeholder: "Ex.: quebrou, venceu, uso da loja" });
  const campoMotivo = rotulo("Motivo", motivo, { classe: "c6", obrigatorio: true });
  const fica = el("div", { class: "conta caixa-troco", role: "status" });
  const total = () => Number(fardos.value) * p.quantidade_embalagem * (p.so_unidade ? 0 : 1) + Number(soltas.value);
  const depois = () => (tipo === "contagem" ? total() : tipo === "entrada" ? atual + total() : atual - total());
  function atualizar() {
    campoMotivo.hidden = tipo !== "saida";
    fica.classList.toggle("erro-texto", depois() < 0);
    substituir(fica, el("span", {}, `Tem ${quantoTem(atual, p)}. Fica com`), el("strong", {}, depois() < 0 ? "menos do que zero" : quantoTem(depois(), p)));
  }
  atualizar();
  abrirModal({
    titulo: `Lançar: ${p.nome}`, descricao: "O seu nome e o horário ficam no histórico.",
    corpo: el("div", { class: "formulario" }, el("div", { class: "grade" },
      el("div", { class: "c6" }, segmentado(TIPOS_DE_LANCAMENTO, tipo, (v) => { tipo = v; atualizar(); })),
      p.so_unidade ? null : rotulo(`${p.tipo_embalagem} com ${p.quantidade_embalagem}`, fardos, { classe: "c3" }), rotulo(p.so_unidade ? "Unidades" : "Unidades soltas", soltas, { classe: "c3" }), campoMotivo), fica),
    acoes: [{ texto: "Voltar" }, {
      texto: "Lançar", principal: true, textoEsperando: "Lançando…",
      aoClicar: async (modal) => {
        if (!fardos.value && !soltas.value) throw new Error("Digite a quantidade.");
        await window.loja.movimentarEstoque({ uid, codigo: p.codigo, tipo, quantidade: total(), motivo: tipo === "saida" ? motivo.value : "" });
        modal.fechar();
        aviso(`${p.nome}: ${NOME_DO_LANCAMENTO[tipo].toLowerCase()} lançada.`);
        await abrirEstoque();
      },
    }],
  });
  (p.so_unidade ? soltas : fardos).focus();
}

function linhasDeMovimento(movimentos, comNome) {
  if (!movimentos.length) return el("p", { class: "fraco" }, "Nenhum lançamento ainda.");
  return el("div", { class: "contas" }, movimentos.map((m) => {
    const p = produtoDaTela(m.codigo);
    return el("div", { class: "conta" }, el("span", {}, comNome ? el("strong", {}, `${m.nome}: `) : null, `${NOME_DO_LANCAMENTO[m.tipo]} de ${quantoTem(m.quantidade, p)}`,
      el("div", { class: "fraco pequeno" }, [formatarData(m.em), m.quem.nome, m.motivo].filter(Boolean).join(" · "))), el("span", {}, `Ficou ${quantoTem(m.depois, p)}`));
  }));
}

async function detalhesDoEstoque(p) {
  const movimentos = await window.loja.movimentosDoEstoque(p.codigo);
  const { minimo = null } = estoque.get(p.codigo) || {};
  const campo = el("input", { class: "campo", type: "text", inputMode: "numeric", maxLength: 6, autocomplete: "off", value: minimo === null ? "" : String(minimo), placeholder: "Sem aviso" });
  campo.addEventListener("input", () => { campo.value = campo.value.replace(/\D/g, ""); });
  abrirModal({
    titulo: p.nome,
    corpo: el("div", { class: "formulario" }, el("div", { class: "grade" }, rotulo("Avisar quando tiver só (unidades)", campo, { classe: "c6", dica: "Aparece como \"Acabando\"." })), linhasDeMovimento(movimentos, false)),
    acoes: [{ texto: "Fechar" }, {
      texto: "Salvar aviso", principal: true,
      aoClicar: async (modal) => { await window.loja.minimoDoEstoque({ codigo: p.codigo, minimo: campo.value === "" ? null : Number(campo.value) }); modal.fechar(); aviso("Aviso salvo."); await abrirEstoque(); },
    }],
  });
}

const campoEstoque = document.getElementById("estoque-busca");
const procurarNoEstoque = () => { mostrarNoEstoque = LINHAS_DO_ESTOQUE; desenharEstoque(); };
function bipouNoEstoque() {
  const lido = campoEstoque.value.trim();
  if (!eCodigoDeBarras(lido)) return;
  const [produto] = filtrarCatalogo(lido);
  const abrir = (p) => { campoEstoque.value = ""; procurarNoEstoque(); lancarNoEstoque(p); };
  if (produto) abrir(produto); else produtoNaoCadastrado(lido, abrir);
}
campoEstoque.addEventListener("input", procurarNoEstoque);
campoEstoque.addEventListener("keydown", (evento) => { if (evento.key === "Enter") { evento.preventDefault(); bipouNoEstoque(); } });
const cameraDoEstoque = botaoLerCodigo((codigo) => { campoEstoque.value = codigo; bipouNoEstoque(); });
if (cameraDoEstoque) campoEstoque.after(cameraDoEstoque);
document.getElementById("estoque-mostrar").addEventListener("change", procurarNoEstoque);
document.getElementById("estoque-movimentos").addEventListener("click", comAviso(async () => {
  abrirModal({ titulo: "Últimos lançamentos", larga: true, corpo: linhasDeMovimento(await window.loja.movimentosDoEstoque(), true), acoes: [{ texto: "Fechar" }] });
}));
