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

// ---------- o dia: da meia-noite às 23h59 (hora deste computador; o servidor da internet usa a de Brasília) ----------

const dois = (n) => String(n).padStart(2, "0");
const diaLocal = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`; };
// [00:00 do dia, 00:00 do seguinte): o seguinte fica de fora
function limitesDoDia(dia) {
  const [a, m, d] = /^\d{4}-\d{2}-\d{2}$/.test(String(dia)) ? dia.split("-").map(Number) : [];
  const de = new Date(a, m - 1, d).getTime();
  if (!Number.isFinite(de) || diaLocal(de) !== dia) throw new Error("Escolha o dia.");
  return [de, new Date(a, m - 1, d + 1).getTime()];
}

// Quem respondeu por cada etapa de um pedido, na ordem em que aconteceu: [{ papel, quem, em }].
function responsaveis({ uid = "", orcamento: o, situacao, recebimento: r, separacao: s, entrega: e }) {
  const lista = [];
  const por = (papel, quem, em) => { const nome = quem && (typeof quem === "string" ? quem : quem.nome); if (nome) lista.push({ papel, quem: nome, em: em || null }); };
  const w = o.whatsapp;
  if (o.origem === "whatsapp" || /^whatsapp-/.test(uid)) {
    por("Atendimento", (w && w.atendeu) || "Robô do WhatsApp", o.criado_em);
    por("Aprovação do pedido", w ? w.aprovou : o.origem === "whatsapp" ? o.atendente : null, w && w.em);
    if (o.origem !== "whatsapp") por("Lançamento da entrega", o.atendente, o.criado_em);
  } else if (o.atendente && o.atendente.codigo === "CAIXA") por("Atendimento", (situacao === "recebido" && r && r.quem) || "Caixa", o.criado_em);
  else por("Atendimento", o.atendente, o.criado_em);
  for (const v of (o.versoes || []).slice(1)) por("Correção", v.quem, v.em);
  if (o.corrigido) por("Correção", o.corrigido.quem, o.corrigido.em);
  if (o.desconto) por("Desconto autorizado", String(o.desconto.autorizado_por || "").replace(/ \(cód\. .*\)$/, ""), null);
  const passos = s ? (s.historico && s.historico.length ? s.historico : [s]) : [];
  const PASSO = { separando: "Separação", pronto: "Liberação do galpão", devolvido: "Devolução ao estoque" };
  for (const p of passos) por(PASSO[p.estado], p.quem, p.em);
  if (situacao === "recebido" && r) por("Caixa", r.quem, r.em);
  if (situacao === "cancelado" && r) por("Cancelamento", r.quem || r.motivo, r.em);
  const ENTREGA = { saiu: "Saída para entrega", entregue: "Entrega concluída" };
  for (const p of (e && e.historico) || []) if (ENTREGA[p.situacao]) por(ENTREGA[p.situacao], p.quem, p.em);
  return lista;
}

// Quantas vezes cada pessoa respondeu por cada etapa no dia.
function equipeDo(pedidos) {
  const pessoas = juntar(pedidos.flatMap((p) => p.responsaveis), (r) => r.quem, (r) => ({ nome: r.quem, papeis: new Map() }), (g, r) => g.papeis.set(r.papel, (g.papeis.get(r.papel) || 0) + 1));
  return pessoas.map((p) => ({ nome: p.nome, papeis: [...p.papeis].map(([papel, vezes]) => ({ papel, vezes })) })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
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

// A lista geral do dia, para o dono: tudo o que aconteceu das 00:00 às 23:59, do jeito que estava às 23:59.
// - Entra o pedido feito, pago, cancelado, separado ou entregue no dia. O dinheiro conta no dia em que foi pago.
// - Pedido das 23:50 pago às 00:10: fica esperando no primeiro dia e pago no segundo.
// Vendedores e produtos somam só o que foi pago.
function relatorioDoDia(dia, { falha, daLoja, linhas }) {
  const [de, ate] = limitesDoDia(dia);
  const hora = (iso) => { const d = new Date(iso); return `${diaLocal(d) === dia ? "" : `${dois(d.getDate())}/${dois(d.getMonth() + 1)} `}${dois(d.getHours())}:${dois(d.getMinutes())}`; };
  const noDia = (iso) => Date.parse(iso) >= de && Date.parse(iso) < ate;
  const pedidos = linhas.map((l) => {
    const decidido = (l.recebimento && l.recebimento.em) || null;
    const depois = l.situacao !== "esperando" && Boolean(decidido) && Date.parse(decidido) >= ate;
    const visto = depois ? { ...l, situacao: "esperando", recebimento: null } : l;
    const feito = l.orcamento.criado_em;
    return {
      ...linhaDoRelatorio(visto), situacao: visto.situacao, feito_em: feito, feito_hora: hora(feito), computador: l.orcamento.computador || "",
      responsaveis: responsaveis(visto).filter((r) => !r.em || Date.parse(r.em) < ate).map((r) => ({ ...r, hora: r.em ? hora(r.em) : "" })),
      outro_dia: visto.situacao !== "esperando" && decidido && !noDia(decidido) ? hora(decidido).split(" ")[0] : "",      // pago ou cancelado antes: não soma de novo
    };
  }).filter((p) => noDia(p.feito_em) || p.responsaveis.some((r) => r.em && noDia(r.em)) || (p.situacao !== "esperando" && !p.outro_dia));
  const parte = (situacao) => { const l = pedidos.filter((p) => p.situacao === situacao && !p.outro_dia); return { pedidos: l.length, total_centavos: soma(l, "total_centavos") }; };
  const equipe = equipeDo(pedidos.map((p) => ({ responsaveis: p.responsaveis.filter((r) => noDia(r.em || p.feito_em)) })));
  return { dia, falha, daLoja, fechado_em: null, pedidos, equipe, esperando: parte("esperando"), cancelado: parte("cancelado"), resumo: resumir(pedidos.filter((p) => p.situacao === "recebido" && !p.outro_dia)) };
}

const doWhatsApp = (p) => ({ atendeu: p.atendente || null, aprovou: p.quem || null, em: p.decidido_em ? new Date(p.decidido_em).toISOString() : null });

// Pedido do chatbot, já aprovado, no formato dos orçamentos (para o caixa). Vale o preço que o cliente aceitou.
function montarDoRobo(p) {
  const e = p.entrega;
  const partes = e.tipo === "entrega" ? e.partes || { endereco: e.endereco } : { endereco: "Retirada na loja" };
  return {
    id: p.id, uid: p.uid, codigo: `W${p.id}`, versao: 1, tipo: "televenda", origem: "whatsapp", criado_em: new Date(p.criado_em).toISOString(),
    whatsapp: doWhatsApp(p),
    atendente: p.quem ? { nome: p.quem, codigo: "WhatsApp" } : null, cliente: p.cliente, observacao: "",
    itens: p.itens.map((i) => ({ codigo: i.codigo, nome: i.nome, modalidade: i.modalidade, descricao_modalidade: i.descricao || "", quantidade: i.quantidade, preco_centavos: i.preco_centavos, subtotal_centavos: i.subtotal_centavos })),
    subtotal_centavos: p.subtotal_centavos, desconto: null,
    entrega: { cliente: p.cliente, telefone: p.telefone, numero: "", bairro: "", complemento: "", referencia: "", ...partes, pagamento: PAGAMENTOS[e.pagamento] ? e.pagamento : "", taxa_centavos: p.taxa_centavos || 0, troco_para_centavos: e.troco_para_centavos || 0 },
    situacao: "aberto", galpao: true, total_centavos: p.subtotal_centavos + (p.taxa_centavos || 0),
  };
}

// O mesmo relatório a partir da fila guardada aqui (caixa.js).
function doBanco(fila, dia) {
  const { lista, pedidos } = fila.periodo(...limitesDoDia(dia));
  const linhas = [...lista.map((l) => ({ uid: l.uid, orcamento: l.dados, situacao: l.situacao, recebimento: l.recebimento, separacao: l.separacao, entrega: l.entrega })), ...pedidos.map((p) => ({ uid: p.uid, orcamento: montarDoRobo(p), situacao: "esperando", recebimento: null }))]
    .sort((a, b) => Date.parse(a.orcamento.criado_em) - Date.parse(b.orcamento.criado_em));
  return relatorioDoDia(dia, { falha: "", daLoja: true, linhas });
}

module.exports = { PAGAMENTOS, responsaveis, doWhatsApp, soma, resumir, linhaDoRelatorio, diaLocal, limitesDoDia, relatorioDoDia, montarDoRobo, doBanco };
