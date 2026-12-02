// Testes dos orçamentos salvos no computador. Rodar: npm test (dentro da pasta programa)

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

function novo() {
  return new Orcamentos(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "alenc-orc-")), "orcamentos.json"));
}

test("o preço vem do catálogo (nunca da tela) e o total é somado em centavos", () => {
  const orcamentos = novo();
  const orcamento = orcamentos.criar({
    cliente: "Maria",
    itens: [
      { codigo: "0001", modalidade: "EMBALAGEM_NORMAL", quantidade: 2, precoCentavos: 1 },
      { codigo: "0001", modalidade: "UNIDADE_COMERCIO", quantidade: 3 },
      { codigo: "0070", modalidade: "UNIDADE_NORMAL", quantidade: 1 },
    ],
  }, CATALOGO);
  assert.equal(orcamento.id, 1);
  assert.deepEqual(orcamento.itens.map((i) => i.preco_centavos), [9000, 911, 4000]);
  assert.equal(orcamento.total_centavos, 18000 + 2733 + 4000);
  assert.equal(orcamento.itens[0].descricao_modalidade, "Fardo c/ 9");
  assert.equal(orcamentos.criar({ itens: [{ codigo: "0070", modalidade: "UNIDADE_NORMAL", quantidade: 1 }] }, CATALOGO).id, 2);
  assert.equal(orcamentos.listar().length, 2);
});

test("recusa produto que saiu do catálogo, modalidade que não vende e quantidade errada", () => {
  const orcamentos = novo();
  assert.throws(() => orcamentos.criar({ itens: [] }, CATALOGO), /vazio/);
  assert.throws(() => orcamentos.criar({ itens: [{ codigo: "9999", modalidade: "UNIDADE_NORMAL", quantidade: 1 }] }, CATALOGO), /não está mais/);
  assert.throws(() => orcamentos.criar({ itens: [{ codigo: "0070", modalidade: "EMBALAGEM_NORMAL", quantidade: 1 }] }, CATALOGO), /não é mais vendido/);
  assert.throws(() => orcamentos.criar({ itens: [{ codigo: "0001", modalidade: "UNIDADE_NORMAL", quantidade: 0 }] }, CATALOGO), /Quantidade/);
  assert.equal(orcamentos.listar().length, 0);
});

test("a página do PDF escapa o que o usuário digita", () => {
  const orcamento = novo().criar({
    cliente: "<script>alert(1)</script>",
    itens: [{ codigo: "0001", modalidade: "UNIDADE_NORMAL", quantidade: 1 }],
  }, CATALOGO);
  const html = paginaDoOrcamento(orcamento, "Cervejão Alencar");
  assert.ok(!html.includes("<script>alert"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("Cervejão Alencar"));
});
