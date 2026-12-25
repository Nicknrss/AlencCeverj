// Relatórios da loja: os pedidos de um dia. O programa da loja (caixa) e o painel web usam as mesmas contas.
"use strict";

const PAGAMENTOS = { pix: "Pix", dinheiro: "Dinheiro", cartao: "Cartão" };
const soma = (lista, campo) => lista.reduce((s, x) => s + x[campo], 0);

function juntar(lista, chave, comecar, somar) {
  const grupos = new Map();
  for (const x of lista) {
    const c = chave(x);
    if (!grupos.has(c)) grupos.set(c, comecar(x));
    somar(grupos.get(c), x);
  }
  return [...grupos.values()];
}

function resumir(recebimentos) {
  const grupo = (chave) => juntar(recebimentos, chave, (r) => ({ nome: chave(r), vendas: 0, total_centavos: 0 }), (g, r) => { g.vendas += 1; g.total_centavos += r.total_centavos; })
    .sort((a, b) => b.total_centavos - a.total_centavos);
  return {
    vendas: recebimentos.length, total_centavos: soma(recebimentos, "total_centavos"), desconto_centavos: soma(recebimentos, "desconto_centavos"), taxa_centavos: soma(recebimentos, "taxa_centavos"),
    pagamentos: Object.fromEntries(["pix", "dinheiro", "cartao"].map((p) => { const l = recebimentos.filter((r) => r.pagamento === p); return [p, { vendas: l.length, total_centavos: soma(l, "total_centavos") }]; })),
    origens: grupo((r) => r.origem),
    vendedores: grupo((r) => r.vendedor),
    produtos: juntar(recebimentos.flatMap((r) => r.itens), (i) => `${i.codigo} ${i.descricao}`, (i) => ({ ...i, quantidade: 0, total_centavos: 0 }), (g, i) => { g.quantidade += i.quantidade; g.total_centavos += i.total_centavos; })
      .sort((a, b) => b.total_centavos - a.total_centavos),
  };
}

// Um pedido em uma linha de relatório. recebimento: null = ainda não foi pago.
function linhaDoRelatorio({ uid, orcamento: o, recebimento: r }) {
  const doChatbot = o.origem === "whatsapp" || /^whatsapp-/.test(uid);
  return {
    uid, id: o.id, codigo: o.codigo || "", cliente: o.cliente || "", em: r ? r.em : null, pagamento: r ? r.pagamento : null, total_centavos: r && r.total_centavos !== undefined ? r.total_centavos : o.total_centavos,
    origem: doChatbot ? "WhatsApp" : o.tipo === "televenda" ? "Entrega" : o.direta || (o.atendente && o.atendente.codigo === "CAIXA") ? "Venda direta" : "Orçamento",
    vendedor: doChatbot ? "Chatbot" : o.atendente && o.atendente.codigo !== "CAIXA" ? o.atendente.nome : "Venda direta",
    desconto_centavos: o.desconto ? o.desconto.centavos : 0, taxa_centavos: o.entrega ? o.entrega.taxa_centavos : 0,
    itens: o.itens.map((i) => ({ codigo: i.codigo, nome: i.nome, descricao: i.descricao_modalidade, quantidade: i.quantidade, total_centavos: i.subtotal_centavos })),
  };
}

// A lista geral do dia, para o dono. Vendedores e produtos somam só o que foi pago.
function relatorioDoDia(dia, { falha, daLoja, linhas }) {
  const pedidos = linhas.map((l) => ({ ...linhaDoRelatorio(l), situacao: l.situacao, feito_em: l.orcamento.criado_em, computador: l.orcamento.computador || "" }));
  const parte = (situacao) => { const l = pedidos.filter((p) => p.situacao === situacao); return { pedidos: l.length, total_centavos: soma(l, "total_centavos") }; };
  return { dia, falha, daLoja, pedidos, esperando: parte("esperando"), cancelado: parte("cancelado"), resumo: resumir(pedidos.filter((p) => p.situacao === "recebido")) };
}

// Pedido do chatbot, já aprovado, no formato dos orçamentos (para o caixa). Vale o preço que o cliente aceitou.
function montarDoRobo(p) {
  const e = p.entrega;
  const partes = e.tipo === "entrega" ? e.partes || { endereco: e.endereco } : { endereco: "Retirada na loja" };
  return {
    id: p.id, uid: p.uid, codigo: `W${p.id}`, versao: 1, tipo: "televenda", origem: "whatsapp", criado_em: new Date(p.criado_em).toISOString(),
    atendente: p.quem ? { nome: p.quem, codigo: "WhatsApp" } : null, cliente: p.cliente, observacao: "",
    itens: p.itens.map((i) => ({ codigo: i.codigo, nome: i.nome, modalidade: i.modalidade, descricao_modalidade: i.descricao || "", quantidade: i.quantidade, preco_centavos: i.preco_centavos, subtotal_centavos: i.subtotal_centavos })),
    subtotal_centavos: p.subtotal_centavos, desconto: null,
    entrega: { cliente: p.cliente, telefone: p.telefone, numero: "", bairro: "", complemento: "", referencia: "", ...partes, pagamento: PAGAMENTOS[e.pagamento] ? e.pagamento : "pix", taxa_centavos: p.taxa_centavos || 0, troco_para_centavos: e.troco_para_centavos || 0 },
    situacao: "aberto", galpao: true, total_centavos: p.subtotal_centavos + (p.taxa_centavos || 0),
  };
}

// O mesmo relatório a partir da fila guardada aqui (caixa.js), para o dono ver no painel web.
function doBanco(fila, dia, de, ate) {
  const { lista, pedidos } = fila.periodo(de, ate);
  const linhas = [...lista.map((l) => ({ uid: l.uid, orcamento: l.dados, situacao: l.situacao, recebimento: l.recebimento })), ...pedidos.map((p) => ({ uid: p.uid, orcamento: montarDoRobo(p), situacao: "esperando", recebimento: null }))]
    .sort((a, b) => Date.parse(a.orcamento.criado_em) - Date.parse(b.orcamento.criado_em));
  return relatorioDoDia(dia, { falha: "", daLoja: true, linhas });
}

module.exports = { soma, resumir, linhaDoRelatorio, relatorioDoDia, montarDoRobo, doBanco };
