// Contas e textos do orçamento. O preço vem SEMPRE do catálogo na hora: a tela nunca informa valor.
"use strict";

const LeitorLista = require("./leitor-lista.js");

const MAXIMO = 10000;
const PAGAMENTOS = { pix: "Pix", dinheiro: "Dinheiro", cartao: "Cartão" };

function reais(centavos) {
  return `R$ ${Math.floor(centavos / 100).toLocaleString("pt-BR")},${String(centavos % 100).padStart(2, "0")}`;
}

function precoDe(produto, modalidade) {
  const p = produto && produto.precos.find((x) => x.modalidade === modalidade && !x.oculto);
  return p && p.valor_centavos !== null ? p : null;
}

// Fardo ou unidade? Preço de comércio só para cliente que a LOJA marcou como comércio.
function escolherModalidade(produto, embalagem, { padrao = "EMBALAGEM", comercio = false } = {}) {
  if (comercio) return LeitorLista.escolherModalidade(produto, { embalagem, comercio: true }, padrao);
  const ordem = (embalagem || padrao) === "EMBALAGEM" ? ["EMBALAGEM_NORMAL", "UNIDADE_NORMAL"] : ["UNIDADE_NORMAL", "EMBALAGEM_NORMAL"];
  return ordem.find((m) => precoDe(produto, m)) || null;
}

// itens [{ codigo, modalidade, quantidade }] → linhas com o preço de agora
function calcular(itens, catalogo) {
  const linhas = [];
  const sairam = [];
  for (const item of itens) {
    const produto = catalogo.produto(item.codigo);
    const preco = precoDe(produto, item.modalidade);
    if (!preco) { sairam.push(produto ? produto.nome : item.nome || item.codigo); continue; }
    linhas.push({
      codigo: item.codigo, nome: produto.nome, modalidade: item.modalidade, descricao: preco.nome, quantidade: item.quantidade,
      preco_centavos: preco.valor_centavos, subtotal_centavos: preco.valor_centavos * item.quantidade,
    });
  }
  return { linhas, sairam, total: linhas.reduce((s, l) => s + l.subtotal_centavos, 0) };
}

// "Impressão digital" do que o cliente viu: só vale o "sim" se nada mudou desde então.
function assinatura(conta) {
  return JSON.stringify(conta.linhas.map((l) => [l.codigo, l.modalidade, l.quantidade, l.preco_centavos]));
}

// Algum item que o cliente viu está com outro preço? Item novo ou quantidade trocada não conta: foi ele que pediu.
function precoMudou(visto, conta) {
  const antes = new Map((visto ? JSON.parse(visto) : []).map(([codigo, modalidade, , preco]) => [`${codigo} ${modalidade}`, preco]));
  return conta.linhas.some((l) => { const p = antes.get(`${l.codigo} ${l.modalidade}`); return p !== undefined && p !== l.preco_centavos; });
}

function listaDeItens(linhas) {
  return linhas.map((l) => `• ${l.quantidade} × ${l.nome} (${l.descricao})\n   ${reais(l.preco_centavos)} cada = *${reais(l.subtotal_centavos)}*`).join("\n");
}

// anotação enquanto o cliente monta o pedido; os valores só aparecem se a loja deixa o robô mandar
function textoAnotado(conta, { naoAchei = [], valores = true } = {}) {
  return [
    `📝 *Veja se anotei certo:*\n\n${valores ? `${listaDeItens(conta.linhas)}\n\n*Total dos itens: ${reais(conta.total)}*` : conta.linhas.map((l) => `• ${l.quantidade} × ${l.nome} (${l.descricao})`).join("\n")}`,
    naoAchei.length ? `⚠️ Não achei: ${naoAchei.join(", ")}. Se quiser, escreva de outro jeito.` : "",
  ].filter(Boolean).join("\n\n");
}

function linhaDaTaxa(entrega, taxa) {
  if (!entrega || entrega.tipo !== "entrega") return "";
  return taxa === null || taxa === undefined ? "Taxa de entrega: a combinar" : taxa ? `Taxa de entrega: ${reais(taxa)}` : "Entrega grátis";
}

// resumo de tudo, para o cliente dizer SIM: nada vai para a loja antes disso
function textoOrcamento(conta, { naoAchei = [], aviso = "", entrega = null, nome = "", telefone = "", taxa = null } = {}) {
  const total = conta.total + (entrega && entrega.tipo === "entrega" ? taxa || 0 : 0);
  return [
    aviso,
    `📋 *Confira seu pedido:*\n\n${listaDeItens(conta.linhas)}\n\n${[linhaDaTaxa(entrega, taxa), `*Total: ${reais(total)}*`].filter(Boolean).join("\n")}`,
    [nome ? `👤 ${[nome, String(telefone).replace(/^55(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3")].filter(Boolean).join(" · ")}` : "", textoEntrega(entrega)].filter(Boolean).join("\n"),
    naoAchei.length ? `⚠️ Não achei: ${naoAchei.join(", ")}. Se quiser, escreva de outro jeito.` : "",
    "Está tudo certo? Responda *SIM* para mandar o pedido para a loja, ou me diga o que mudar.",
  ].filter(Boolean).join("\n\n");
}

// Pedido alterado depois da lista: vai o resumo pronto, sem perguntar de novo.
function textoRecebido(conta, { numero, entrega, taxa = null }) {
  const total = conta.total + (entrega && entrega.tipo === "entrega" ? taxa || 0 : 0);
  return [
    `🙌 Recebemos seu pedido *nº ${numero}*!`,
    `${listaDeItens(conta.linhas)}\n\n${[linhaDaTaxa(entrega, taxa), `*Total: ${reais(total)}*`].filter(Boolean).join("\n")}`,
    textoEntrega(entrega),
    "Ele ainda *não está confirmado*: a loja vai conferir e já te responde por aqui. Se algo estiver errado, é só falar.",
  ].filter(Boolean).join("\n\n");
}

function textoEntrega(entrega) {
  if (!entrega || !entrega.tipo) return "";
  let pagamento = PAGAMENTOS[entrega.pagamento] || "";
  if (entrega.troco_para_centavos) pagamento += ` (troco para ${reais(entrega.troco_para_centavos)})`;
  return [
    entrega.tipo === "retirada" ? "🏪 Retirada na loja" : `🛵 Entrega: ${entrega.endereco || "falta o endereço"}`,
    pagamento ? `💳 Pagamento: ${pagamento}` : "",
  ].filter(Boolean).join("\n");
}

function textoAprovado(pedido) {
  const entrega = pedido.entrega.tipo === "entrega";
  const taxa = pedido.taxa_centavos;
  const total = pedido.subtotal_centavos + (taxa || 0);
  return [
    `✅ *Pedido nº ${pedido.id} confirmado!*`,
    listaDeItens(pedido.itens),
    [entrega && taxa ? `Taxa de entrega: ${reais(taxa)}` : "", `*Total: ${reais(total)}*`,
      entrega && taxa === null ? "(taxa de entrega a combinar)" : ""].filter(Boolean).join("\n"),
    textoEntrega(pedido.entrega),
    "Obrigado pela preferência!",
  ].filter(Boolean).join("\n\n");
}

module.exports = { MAXIMO, PAGAMENTOS, reais, precoDe, escolherModalidade, calcular, assinatura, precoMudou, textoRecebido, textoAnotado, textoOrcamento, textoEntrega, textoAprovado };
