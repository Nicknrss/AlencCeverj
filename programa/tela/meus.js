"use strict";

// Vendas > Meus orçamentos: o vendedor acha pelo código o que ele mesmo fez, muda e manda corrigido para o caixa
// ou para o galpão. Ele não vê os dos outros; a chefia vê todos. Depois de pago não muda mais.

let meusOrcamentos = [];

async function abrirMeusOrcamentos() {
  desenharMeus();
  const { falha, linhas } = await window.loja.meusOrcamentos();
  meusOrcamentos = linhas;
  const nota = document.getElementById("meus-falha");
  nota.hidden = !falha;
  nota.textContent = falha ? `Só aparecem os feitos neste computador. ${falha}` : "";
  desenharMeus();
}

const podeMudar = (l) => l.situacao === "esperando" && !["saiu", "entregue"].includes(l.orcamento.situacao);

function ondeEsta(l) {
  if (l.situacao === "recebido") return ["ok", `Pago em ${NOME_FORMA[l.recebimento.pagamento]}`];
  if (l.situacao === "cancelado") return ["", "Cancelado"];
  if (l.correcao) return ["alerta", "O galpão precisa ver a correção"];
  if (l.separacao) return l.separacao.estado === "pronto" ? ["ok", `Separado por ${nomeDeQuemSepara(l)}, no caixa`] : ["alerta", `Separando: ${nomeDeQuemSepara(l)}`];
  return l.orcamento.galpao ? ["alerta", "No galpão, ninguém pegou ainda"] : ["alerta", "No caixa"];
}

function desenharMeus() {
  const procura = normalizar(document.getElementById("meus-busca").value.trim()).replace(/^#/, "");
  const hoje = new Date().toDateString();
  const achados = meusOrcamentos.filter(({ orcamento: o }) => (procura
    ? normalizar(o.codigo || "").startsWith(procura) || String(o.id) === procura || normalizar(o.cliente || "").includes(procura)
    : new Date(o.criado_em).toDateString() === hoje));
  substituir(document.getElementById("meus-lista"), achados.map(cartaoDoMeu),
    achados.length ? null : el("div", { class: "vazio-grande" }, icone("documento"), el("h2", {}, procura ? "Nenhum orçamento encontrado" : "Nenhum orçamento hoje"),
      el("p", {}, procura ? "Confira o código. Aqui aparecem só os que você fez." : "Para achar um de outro dia, digite o código ou o cliente.")));
}

function cartaoDoMeu(linha) {
  const o = linha.orcamento;
  const [cor, onde] = ondeEsta(linha);
  return el("article", { class: "cartao caixa-item" },
    el("div", { class: "caixa-dados" },
      el("div", { class: "caixa-nome" }, el("strong", { class: "codigo-orcamento" }, o.codigo || `nº ${o.id}`), origemDaLinha(linha), el("strong", { class: "caixa-cliente" }, o.cliente || "Sem nome"), el("span", { class: `etiqueta ${cor}` }, onde)),
      el("p", {}, o.itens.map((i) => `${i.quantidade}× ${i.nome} (${i.descricao_modalidade})`).join(", ")),
      el("p", { class: "fraco pequeno" }, [`nº ${o.id}`, formatarData(o.criado_em), abre("galpao") ? `Feito por ${o.atendente.nome}` : "", o.versao > 1 ? `Corrigido ${o.versao - 1}×` : ""].filter(Boolean).join(" · "))),
    el("div", { class: "caixa-acoes" }, el("strong", { class: "caixa-valor" }, formatarReais(o.total_centavos)),
      podeMudar(linha) ? el("button", { type: "button", class: "botao botao-principal", onclick: comAviso(() => comecarCorrecao(linha)) }, "Alterar") : null,
      podeMudar(linha) && o.direta && podeReceberAqui() ? el("button", { type: "button", class: "botao botao-secundario", onclick: comAviso(async () => { await conferirCaixaDaqui(); await receberOrcamento(linha); await abrirMeusOrcamentos(); }) }, "Receber") : null,
      o.direta && linha.situacao === "recebido" ? (NO_TELEFONE ? botaoNota(linha.uid, "Abrir a nota") : el("button", { type: "button", class: "botao-link", onclick: () => imprimirNota(linha.uid) }, "Imprimir a nota")) : null));
}

// Abre o orçamento para mudar: balcão na tela de orçamento, entrega no formulário de entrega.
async function comecarCorrecao({ uid, orcamento: o, separacao }) {
  const entrega = o.tipo === "televenda";
  const temOutro = entrega ? televenda.itens.length || televenda.cliente : carrinho.length;
  if (temOutro && !(await confirmarAcao({ titulo: "Trocar o que está em andamento?", descricao: "Os itens que já estão na tela serão apagados para abrir este orçamento.", botao: "Trocar", perigo: true }))) return;
  const correcao = { uid, codigo: o.codigo || `nº ${o.id}`, versao: o.versao || 1, impresso: Boolean(separacao) };
  const vendidos = o.itens.map((i) => { const produto = produtoDaTela(i.codigo); return { i, produto, preco: produto && precoDe(produto, i.modalidade) }; });
  const ficam = vendidos.filter(({ preco }) => preco && preco.valor_centavos !== null);
  const emReais = (centavos) => (centavos ? reaisParaCampo(centavos / 100) : "");
  if (entrega) {
    const { taxa_centavos: taxa, troco_para_centavos: troco, ...dados } = o.entrega;
    televenda = { ...PEDIDO_VAZIO(), ...dados, taxa: emReais(taxa), trocoPara: emReais(troco), observacao: o.observacao, corrigindo: correcao, atendente: o.atendente,
      itens: ficam.map(({ i }) => ({ codigo: i.codigo, modalidade: i.modalidade, quantidade: i.quantidade })) };
    guardarTelevenda();
    delete document.getElementById("televenda-formulario").dataset.montado;
  } else {
    esvaziarOrcamento();
    for (const { i, produto, preco } of ficam) adicionarAoCarrinho(produto, preco, i.quantidade);
    atendente = { ...o.atendente, descontoProprio: o.atendente.codigo === pessoa.codigo ? pessoa.descontoProprio : 0 };
    corrigindo = correcao;
    document.getElementById("cliente").value = o.cliente || "";
    document.getElementById("observacao").value = o.observacao || "";
    if (o.desconto) desconto = { tipo: o.desconto.tipo, valor: o.desconto.valor, motivo: o.desconto.motivo, manter: true, autorizacao: null, nome: o.desconto.autorizado_por, descontoMaximo: Math.max(o.desconto.percentual, o.desconto.tipo === "percentual" ? o.desconto.valor : 0) + 0.01 };
    salvarCarrinho();
  }
  await mostrarTela(entrega ? "televendas" : "consulta");
  if (ficam.length < vendidos.length) aviso(`Saiu do catálogo e não entrou: ${vendidos.filter((v) => !ficam.includes(v)).map((v) => v.i.nome).join(", ")}.`, true);
  else if (ficam.some(({ i, preco }) => preco.valor_centavos !== i.preco_centavos)) aviso("O preço de algum produto mudou. A correção usa o preço de hoje.", true);
}

const textoDaCorrecao = (c) => (c.impresso ? "O galpão já pegou este pedido. A correção também vai para ele, com o que tirar e o que pôr." : "O galpão ainda não pegou este pedido.");
const avisoDeCorrigido = ({ orcamento, noGalpao }) => `${orcamento.codigo} corrigido. ${noGalpao ? "O galpão já tinha pegado: lá aparece o que mudou." : orcamento.galpao ? "Foi para o galpão." : "Foi para o caixa."}`;

document.getElementById("meus-busca").addEventListener("input", desenharMeus);
setInterval(() => { if (telaAtual === "meus") abrirMeusOrcamentos().catch(() => { /* tenta de novo já já */ }); }, 8000);
