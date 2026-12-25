// Testes dos orçamentos e pedidos de televendas salvos no computador.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Orcamentos, paginaDoOrcamento } = require("../orcamentos.js");

const CATALOGO = {
  produtos: [
    {
      codigo: "0001", nome: "Coca-Cola 2L", categoria: "Refrigerante", ativo: true,
      embalagem: { tipo: "Fardo", quantidade: 9 },
      precos: { unidade: 12, embalagem: 90, embalagem_comercio: 82, unidade_comercio: 9.11 },
    },
    {
      codigo: "0070", nome: "Brazuka 700ml", categoria: "Cachaça", ativo: true, embalagem: null,
      precos: { unidade: 40, embalagem: null, embalagem_comercio: null, unidade_comercio: 37 },
    },
  ],
};
const MARIA = { nome: "Maria", codigo: "002", cargo: "Caixa" };
const FARDO_COCA = [{ codigo: "0001", modalidade: "EMBALAGEM_NORMAL", quantidade: 2 }];   // R$ 180,00

function novo() {
  return new Orcamentos(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "alenc-orc-")), "orcamentos.json"));
}

test("o preço vem do catálogo (nunca da tela), o total é em centavos e grava quem atendeu", () => {
  const orcamentos = novo();
  const orcamento = orcamentos.criar({
    cliente: "Joana",
    itens: [
      { codigo: "0001", modalidade: "EMBALAGEM_NORMAL", quantidade: 2, precoCentavos: 1 },
      { codigo: "0001", modalidade: "UNIDADE_COMERCIO", quantidade: 3 },
      { codigo: "0070", modalidade: "UNIDADE_NORMAL", quantidade: 1 },
    ],
  }, CATALOGO, null, MARIA);
  assert.equal(orcamento.id, 1);
  assert.equal(orcamento.tipo, "balcao");
  assert.deepEqual(orcamento.itens.map((i) => i.preco_centavos), [9000, 911, 4000]);
  assert.equal(orcamento.total_centavos, 18000 + 2733 + 4000);
  assert.equal(orcamento.itens[0].descricao_modalidade, "Fardo c/ 9");
  assert.deepEqual(orcamento.atendente, { nome: "Maria", codigo: "002", cargo: "Caixa" });
  assert.equal(orcamentos.criar({ itens: [{ codigo: "0070", modalidade: "UNIDADE_NORMAL", quantidade: 1 }] }, CATALOGO, null, MARIA).id, 2);
  assert.equal(orcamentos.listar().length, 2);
});

test("sem ninguém no caixa não gera orçamento", () => {
  assert.throws(() => novo().criar({ itens: FARDO_COCA }, CATALOGO, null, null), /Digite o seu código/);
});

test("recusa produto que saiu do catálogo, modalidade que não vende e quantidade errada", () => {
  const orcamentos = novo();
  assert.throws(() => orcamentos.criar({ itens: [] }, CATALOGO, null, MARIA), /vazio/);
  assert.throws(() => orcamentos.criar({ itens: [{ codigo: "9999", modalidade: "UNIDADE_NORMAL", quantidade: 1 }] }, CATALOGO, null, MARIA), /não está mais/);
  assert.throws(() => orcamentos.criar({ itens: [{ codigo: "0070", modalidade: "EMBALAGEM_NORMAL", quantidade: 1 }] }, CATALOGO, null, MARIA), /não é mais vendido/);
  assert.throws(() => orcamentos.criar({ itens: [{ codigo: "0001", modalidade: "UNIDADE_NORMAL", quantidade: 0 }] }, CATALOGO, null, MARIA), /Quantidade/);
  assert.equal(orcamentos.listar().length, 0);
});

test("a página do PDF escapa o que o usuário digita e mostra quem atendeu", () => {
  const orcamento = novo().criar({
    cliente: "<script>alert(1)</script>",
    itens: [{ codigo: "0001", modalidade: "UNIDADE_NORMAL", quantidade: 1 }],
  }, CATALOGO, null, MARIA);
  const html = paginaDoOrcamento(orcamento, "Cervejão Alencar");
  assert.ok(!html.includes("<script>alert"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("Cervejão Alencar"));
  assert.ok(html.includes("Atendido por: <strong>Maria (cód. 002)</strong>"));
});

test("desconto: respeita o limite de quem autorizou e aparece no PDF", () => {
  const orcamentos = novo();
  const autorizacao = { nome: "Maria", codigo: "002", descontoMaximo: 5 };

  const comPercentual = orcamentos.criar({ itens: FARDO_COCA, desconto: { tipo: "percentual", valor: 5, motivo: "cliente antigo" } }, CATALOGO, autorizacao, MARIA);
  assert.equal(comPercentual.subtotal_centavos, 18000);
  assert.equal(comPercentual.desconto.centavos, 900);
  assert.equal(comPercentual.total_centavos, 17100);
  assert.equal(comPercentual.desconto.autorizado_por, "Maria (cód. 002)");

  assert.equal(orcamentos.criar({ itens: FARDO_COCA, desconto: { tipo: "valor", valor: 9 } }, CATALOGO, autorizacao, MARIA).total_centavos, 17100);
  assert.throws(() => orcamentos.criar({ itens: FARDO_COCA, desconto: { tipo: "valor", valor: 10 } }, CATALOGO, autorizacao, MARIA), /no máximo 5%/);
  assert.throws(() => orcamentos.criar({ itens: FARDO_COCA, desconto: { tipo: "percentual", valor: 5 } }, CATALOGO, null, MARIA), /sem autorização/i);
  assert.throws(() => orcamentos.criar({ itens: FARDO_COCA, desconto: { tipo: "valor", valor: 180 } }, CATALOGO, { nome: "Dono", descontoMaximo: 100 }, MARIA), /igual ou maior/);

  const html = paginaDoOrcamento(comPercentual, "Loja");
  assert.ok(html.includes("autorizado por Maria (cód. 002)"));
  assert.ok(html.includes("cliente antigo"));
});

test("televendas: grava cliente, endereço, pagamento, taxa de entrega e a situação", () => {
  const orcamentos = novo();
  const entrega = { cliente: "Seu Zé", telefone: "(61) 99999-0000", endereco: "Quadra 10 Conjunto B", numero: "12", bairro: "Sobradinho", pagamento: "dinheiro", trocoPara: 200, taxa: 5 };
  const pedido = orcamentos.criar({ tipo: "televenda", itens: FARDO_COCA, entrega }, CATALOGO, null, MARIA);
  assert.equal(pedido.tipo, "televenda");
  assert.equal(pedido.cliente, "Seu Zé");
  assert.equal(pedido.total_centavos, 18500);                // 180 + 5 de entrega
  assert.equal(pedido.entrega.troco_para_centavos, 20000);
  assert.equal(pedido.situacao, "aberto");

  assert.throws(() => orcamentos.criar({ tipo: "televenda", itens: FARDO_COCA, entrega: { ...entrega, cliente: "" } }, CATALOGO, null, MARIA), /nome do cliente/);
  assert.throws(() => orcamentos.criar({ tipo: "televenda", itens: FARDO_COCA, entrega: { ...entrega, endereco: " " } }, CATALOGO, null, MARIA), /endereço/);
  assert.throws(() => orcamentos.criar({ tipo: "televenda", itens: FARDO_COCA, entrega: { ...entrega, trocoPara: 100 } }, CATALOGO, null, MARIA), /troco é menor/);
  assert.throws(() => orcamentos.criar({ tipo: "televenda", itens: FARDO_COCA, entrega: { ...entrega, pagamento: "fiado" } }, CATALOGO, null, MARIA), /forma de pagamento/);

  assert.equal(orcamentos.mudarSituacao(pedido.id, "saiu").situacao, "saiu");
  assert.equal(orcamentos.mudarSituacao(pedido.id, "entregue").historico_situacao.length, 2);
  assert.throws(() => orcamentos.mudarSituacao(pedido.id, "perdido"), /inválida/);
});

test("apagar do histórico: um, vários ou todos — e a numeração nunca volta para trás", () => {
  const orcamentos = novo();
  for (let i = 0; i < 4; i++) orcamentos.criar({ itens: FARDO_COCA }, CATALOGO, null, MARIA);
  assert.deepEqual(orcamentos.apagar([2, 3]), { apagados: 2, restam: 2 });
  assert.deepEqual(orcamentos.listar().map((o) => o.id), [1, 4]);
  assert.deepEqual(orcamentos.apagar("todos"), { apagados: 2, restam: 0 });
  // o próximo continua do 5 (um PDF "Orcamento-0001" antigo nunca é sobrescrito)
  assert.equal(orcamentos.criar({ itens: FARDO_COCA }, CATALOGO, null, MARIA).id, 5);
  assert.throws(() => orcamentos.apagar([]), /Nenhum orçamento/);
});
