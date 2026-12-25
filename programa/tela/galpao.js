"use strict";

// Aba Galpão: pedidos para separar (entregas, chatbot e os que o vendedor mandou). Imprimir já marca
// "Em separação", e o caixa vê; "Pronto" avisa o caixa. A fila é a mesma do caixa.js.

// Cancelado ou corrigido depois de impresso também aparece: alguém tem um papel errado na mão.
const aDevolver = (l) => l.situacao === "cancelado" && Boolean(l.separacao) && l.separacao.estado !== "devolvido";
const paraSeparar = (l) => l.orcamento.galpao && (aDevolver(l) || (l.situacao !== "cancelado" && (Boolean(l.correcao) || !(l.separacao && l.separacao.estado === "pronto"))));
const urgencia = (l) => (aDevolver(l) || l.correcao ? 0 : 1);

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
    el("div", { class: "pedido-linha fraco pequeno" }, el("span", {}, `${formatarHora(l.separacao.em)} · ${l.separacao.quem.nome}`),
      l.situacao === "esperando" ? el("button", { type: "button", class: "botao-link", onclick: (e) => mudarSeparacao(e.target, l, "separando") }, "Ainda não está pronto") : null))),
  prontos.length ? null : el("p", { class: "fraco vazio-pedidos" }, "Nada separado hoje."));
}

function cartaoDoGalpao(linha) {
  const o = linha.orcamento;
  const pegou = linha.separacao;
  const mudou = linha.correcao;
  const imprimir = el("button", { type: "button", class: `botao ${pegou && !mudou ? "botao-secundario" : "botao-principal"}` }, icone("impressora"), mudou ? "Imprimir a correção" : pegou ? "Imprimir de novo" : "Imprimir pedido");
  imprimir.addEventListener("click", async () => {
    imprimir.disabled = true;
    try { await window.loja.imprimirDoGalpao(linha.uid); await atualizarCaixa(); } catch (erro) { aviso(erroDoPrograma(erro), true); } finally { imprimir.disabled = false; }
  });
  const item = (i) => [el("strong", {}, `${i.quantidade} × ${i.descricao_modalidade}`), el("span", {}, i.nome)];
  if (aDevolver(linha)) {
    return el("article", { class: "cartao caixa-item galpao-item galpao-mudou" },
      el("div", { class: "caixa-dados" },
        el("div", { class: "caixa-nome" }, el("strong", { class: "codigo-orcamento" }, o.codigo || `nº ${o.id}`), el("strong", { class: "caixa-cliente" }, o.cliente || "Sem nome"), el("span", { class: "etiqueta perigo" }, "Cancelado")),
        el("p", { class: "mensagem erro" }, "Este pedido foi cancelado depois de impresso. Jogue fora o papel e guarde os produtos de volta."),
        el("ul", { class: "galpao-lista" }, pegou.itens.map((i) => el("li", {}, item(i))))),
      el("div", { class: "caixa-acoes" }, el("button", { type: "button", class: "botao botao-principal", onclick: (e) => mudarSeparacao(e.currentTarget, linha, "devolvido") }, icone("certo"), "Guardei de volta")));
  }
  return el("article", { class: `cartao caixa-item galpao-item${mudou ? " galpao-mudou" : ""}` },
    el("div", { class: "caixa-dados" },
      el("div", { class: "caixa-nome" }, el("strong", { class: "codigo-orcamento" }, o.codigo || `nº ${o.id}`), origemDaLinha(linha), el("strong", { class: "caixa-cliente" }, o.cliente || "Sem nome"),
        pegou ? el("span", { class: "etiqueta alerta" }, `Em separação · ${pegou.quem.nome}`) : o.versao > 1 ? el("span", { class: "etiqueta destaque" }, "Corrigido") : null),
      mudou ? [el("p", { class: "mensagem erro" }, "Mudou depois de impresso. Jogue fora o papel antigo e imprima a correção."),
        el("ul", { class: "mudancas" }, mudou.tirar.map((i) => el("li", { class: "tirar" }, "Tirar ", item(i))), mudou.colocar.map((i) => el("li", { class: "por" }, "Pôr ", item(i))), mudou.tirar.length || mudou.colocar.length ? null : el("li", {}, "Os produtos são os mesmos; mudou outra informação.")),
        el("p", { class: "fraco pequeno" }, "Como fica:")] : null,
      el("ul", { class: "galpao-lista" }, o.itens.map((i) => el("li", {}, el("strong", {}, `${i.quantidade} × ${i.descricao_modalidade}`), el("span", {}, i.nome)))),
      o.observacao ? el("p", {}, `Obs.: ${o.observacao}`) : null,
      el("p", { class: "fraco pequeno" }, detalhesDaLinha(linha))),
    el("div", { class: "caixa-acoes" }, imprimir, mudou ? null : pegou
      ? el("button", { type: "button", class: "botao botao-principal", onclick: (e) => mudarSeparacao(e.currentTarget, linha, "pronto") }, icone("certo"), "Pronto, foi para o caixa")
      : el("button", { type: "button", class: "botao botao-secundario", onclick: (e) => mudarSeparacao(e.currentTarget, linha, "separando") }, "Em separação")));
}

async function mudarSeparacao(botao, linha, estado) {
  botao.disabled = true;
  try {
    await window.loja.separarNoGalpao(linha.uid, estado, linha.orcamento.versao || 1);
    aviso({ separando: "Em separação. O caixa já está vendo.", pronto: "Pronto. O caixa já foi avisado.", devolvido: "Certo. O pedido cancelado saiu da lista." }[estado] || "Voltou para a lista.");
    await atualizarCaixa();
  } catch (erro) { aviso(erroDoPrograma(erro), true); botao.disabled = false; }
}
