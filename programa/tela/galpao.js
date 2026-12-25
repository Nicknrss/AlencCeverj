"use strict";

// Aba Galpão: pedidos para separar (entregas, chatbot e os que o vendedor mandou). Quem pega fica responsável:
// o nome aparece para todos, no galpão e no caixa. A lista é marcada na tela; imprimir é opcional, só no computador.
// "Pronto" avisa o caixa. A fila é a mesma do caixa.js.

// Cancelado ou corrigido depois que alguém pegou também aparece: a pessoa está com a lista errada.
const aDevolver = (l) => l.situacao === "cancelado" && Boolean(l.separacao) && l.separacao.estado !== "devolvido";
const paraSeparar = (l) => l.orcamento.galpao && (aDevolver(l) || (l.situacao !== "cancelado" && (Boolean(l.correcao) || !(l.separacao && l.separacao.estado === "pronto"))));
const ehMeu = (l) => Boolean(l.separacao && l.separacao.quem && pessoa && l.separacao.quem.codigo === pessoa.codigo);
const urgencia = (l) => (aDevolver(l) || l.correcao ? 0 : ehMeu(l) ? 1 : l.separacao ? 3 : 2);      // de outra pessoa vai para o fim

function desenharGalpao() {
  const falha = document.getElementById("galpao-falha");
  falha.hidden = !filaCaixa.falha;
  falha.textContent = filaCaixa.falha ? `Só aparecem os pedidos deste computador. ${filaCaixa.falha}` : "";
  const fila = filaCaixa.linhas.filter(paraSeparar).sort((a, b) => urgencia(a) - urgencia(b) || a.orcamento.criado_em.localeCompare(b.orcamento.criado_em));
  substituir(document.getElementById("galpao-fila"), fila.map(cartaoDoGalpao),
    fila.length ? null : el("div", { class: "vazio-grande" }, icone("galpao"), el("h2", {}, "Nada para separar"), el("p", {}, "Os pedidos aparecem aqui sozinhos.")));
  const hoje = new Date().toDateString();
  const prontos = filaCaixa.linhas.filter((l) => l.orcamento.galpao && l.situacao !== "cancelado" && !l.correcao && l.separacao && l.separacao.estado === "pronto" && new Date(l.separacao.em).toDateString() === hoje)
    .sort((a, b) => b.separacao.em.localeCompare(a.separacao.em));
  substituir(document.getElementById("galpao-prontos"), prontos.map((l) => el("article", { class: "pedido" },
    el("div", { class: "pedido-topo" }, el("strong", {}, nomeDaLinha(l)), l.situacao === "recebido" ? el("span", { class: "etiqueta ok" }, "Pago") : null),
    el("div", { class: "pedido-linha fraco pequeno" }, el("span", {}, `${formatarHora(l.separacao.em)} · Separado por ${l.separacao.quem.nome}`),
      l.situacao === "esperando" ? el("button", { type: "button", class: "botao-link", onclick: (e) => mudarSeparacao(e.currentTarget, l, "separando") }, "Ainda não está pronto") : null))),
  prontos.length ? null : el("p", { class: "fraco vazio-pedidos" }, "Nada separado hoje."));
}

// ---------- itens já separados (marcados neste aparelho; vale para esta versão do pedido) ----------

const CHAVE_MARCADOS = "galpao-marcados";
const chaveDaLista = (l) => `${l.uid}:${l.orcamento.versao || 1}`;
function lerMarcados() { try { return JSON.parse(localStorage.getItem(CHAVE_MARCADOS)) || {}; } catch { return {}; } }
function marcadosDe(linha) { return new Set(lerMarcados()[chaveDaLista(linha)] || []); }
function marcarItem(linha, indice, sim) {
  const marcados = marcadosDe(linha);
  if (sim) marcados.add(indice); else marcados.delete(indice);
  const naFila = new Set(filaCaixa.linhas.map(chaveDaLista));
  const todos = Object.fromEntries(Object.entries(lerMarcados()).filter(([chave]) => naFila.has(chave)));      // os antigos saem
  try { localStorage.setItem(CHAVE_MARCADOS, JSON.stringify({ ...todos, [chaveDaLista(linha)]: [...marcados] })); } catch { /* só não lembra */ }
}

function cartaoDoGalpao(linha) {
  const o = linha.orcamento;
  const pegou = linha.separacao;
  const mudou = linha.correcao;
  const meu = ehMeu(linha);
  const deOutro = Boolean(pegou) && !meu;
  const item = (i) => [el("strong", {}, `${i.quantidade} × ${i.descricao_modalidade}`), el("span", {}, i.nome)];
  const acao = (texto, classe, nomeIcone, funcao) => el("button", { type: "button", class: classe, onclick: (e) => funcao(e.currentTarget) }, nomeIcone ? icone(nomeIcone) : null, texto);
  const topo = (...etiquetas) => el("div", { class: "caixa-nome" }, el("strong", { class: "codigo-orcamento" }, o.codigo || `nº ${o.id}`), origemDaLinha(linha), el("strong", { class: "caixa-cliente" }, o.cliente || "Sem nome"), etiquetas);
  if (aDevolver(linha)) {
    return el("article", { class: "cartao caixa-item galpao-item galpao-mudou" },
      el("div", { class: "caixa-dados" },
        topo(el("span", { class: "etiqueta perigo" }, "Cancelado")),
        el("p", { class: "mensagem erro" }, `Este pedido foi cancelado depois que ${meu ? "você" : nomeDeQuemSepara(linha)} pegou. Guarde os produtos de volta.`),
        el("ul", { class: "galpao-lista" }, pegou.itens.map((i) => el("li", {}, item(i))))),
      el("div", { class: "caixa-acoes" }, acao("Guardei de volta", "botao botao-principal", "certo", (b) => mudarSeparacao(b, linha, "devolvido"))));
  }

  const imprimir = NO_TELEFONE ? null : acao(mudou ? "Imprimir a correção" : "Imprimir", pegou && !mudou ? "botao-link" : "botao botao-secundario", pegou && !mudou ? null : "impressora", async (b) => {
    b.disabled = true;
    try { await window.loja.imprimirDoGalpao(linha.uid); await atualizarCaixa(); } catch (erro) { aviso(erroDoPrograma(erro), true); } finally { b.disabled = false; }
  });
  const assumir = acao("Assumir no lugar", "botao botao-secundario", null, async (b) => {
    if (await confirmarAcao({ titulo: `Assumir o pedido de ${nomeDeQuemSepara(linha)}?`, descricao: "Você passa a ser a pessoa responsável pela separação.", botao: "Assumir" })) mudarSeparacao(b, linha, "separando", { assumir: true, conferiu: true });
  });
  const pronto = acao("Pronto, foi para o caixa", "botao botao-principal", "certo", async (b) => {
    const faltam = o.itens.length - marcadosDe(linha).size;
    if (faltam && faltam < o.itens.length && !(await confirmarAcao({ titulo: `${faltam === 1 ? "Falta" : "Faltam"} ${plural(faltam, "item", "itens")} por marcar`, descricao: "Confira se está tudo separado.", botao: "Está tudo separado", voltar: "Vou conferir" }))) return;
    mudarSeparacao(b, linha, "pronto");
  });
  const botoes = mudou
    ? [acao(deOutro ? "Vi o que mudou, eu separo" : "Vi o que mudou", "botao botao-principal", "certo", (b) => mudarSeparacao(b, linha, "separando", { conferiu: true, assumir: deOutro })), imprimir]
    : !pegou ? [acao("Separar este pedido", "botao botao-principal", "certo", (b) => mudarSeparacao(b, linha, "separando")), imprimir]
      : meu ? [pronto, imprimir] : [assumir, imprimir];

  const marcados = marcadosDe(linha);
  const lista = meu && !mudou
    ? el("ul", { class: "galpao-lista galpao-marcar" }, o.itens.map((i, n) => el("li", {}, el("label", {}, el("input", { type: "checkbox", checked: marcados.has(n), onchange: (e) => marcarItem(linha, n, e.target.checked) }), el("span", { class: "galpao-texto" }, item(i))))))
    : el("ul", { class: "galpao-lista" }, o.itens.map((i) => el("li", {}, item(i))));
  return el("article", { class: `cartao caixa-item galpao-item${mudou ? " galpao-mudou" : ""}${meu && !mudou ? " galpao-meu" : ""}` },
    el("div", { class: "caixa-dados" },
      topo(pegou ? el("span", { class: `etiqueta ${meu ? "destaque" : "alerta"}` }, `Separando: ${pegou.quem.nome}${meu ? " (você)" : ""}`) : o.versao > 1 ? el("span", { class: "etiqueta destaque" }, "Corrigido") : null),
      mudou ? [el("p", { class: "mensagem erro" }, "O vendedor mudou este pedido. Se alguém imprimiu, jogue fora o papel antigo."),
        el("ul", { class: "mudancas" }, mudou.tirar.map((i) => el("li", { class: "tirar" }, "Tirar ", item(i))), mudou.colocar.map((i) => el("li", { class: "por" }, "Pôr ", item(i))), mudou.tirar.length || mudou.colocar.length ? null : el("li", {}, "Os produtos são os mesmos; mudou outra informação.")),
        el("p", { class: "fraco pequeno" }, "Como fica:")] : null,
      lista,
      o.observacao ? el("p", {}, `Obs.: ${o.observacao}`) : null,
      el("p", { class: "fraco pequeno" }, detalhesDaLinha(linha))),
    el("div", { class: "caixa-acoes" }, botoes));
}

async function mudarSeparacao(botao, linha, estado, opcoes) {
  botao.disabled = true;
  try {
    await window.loja.separarNoGalpao(linha.uid, estado, linha.orcamento.versao || 1, opcoes);
    aviso({ separando: "O pedido é seu. O caixa já está vendo.", pronto: "Pronto. O caixa já foi avisado.", devolvido: "Certo. O pedido cancelado saiu da lista." }[estado] || "Voltou para a lista.");
  } catch (erro) { aviso(erroDoPrograma(erro), true); } finally { botao.disabled = false; }
  await atualizarCaixa().catch((erro) => aviso(erroDoPrograma(erro), true));
}
