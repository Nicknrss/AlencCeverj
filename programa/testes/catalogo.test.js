// Testes das regras do catálogo. Rodar: npm test (dentro da pasta programa)

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const catalogo = require("../catalogo.js");

function produto(mudancas = {}) {
  return {
    codigo: "0001",
    nome: "Coca-Cola 2L",
    categoria: "Refrigerante",
    embalagem: { tipo: "Fardo", quantidade: 9 },
    ativo: true,
    precos: { unidade: 12, embalagem: 90, embalagem_comercio: 82, unidade_comercio: 9.11 },
    ...mudancas,
  };
}

test("o catálogo real da pasta data passa nas regras", () => {
  const arquivo = path.join(__dirname, "..", "..", "data", "produtos_e_precos.json");
  const dados = JSON.parse(fs.readFileSync(arquivo, "utf8"));
  assert.deepEqual(catalogo.validar(dados), []);
  assert.ok(dados.produtos.length > 600);
});

test("unidade comércio = fardo comércio ÷ quantidade, arredondando meio centavo para cima", () => {
  assert.equal(catalogo.unidadeComercio(82, 9), 9.11);     // 9,111…
  assert.equal(catalogo.unidadeComercio(0.15, 2), 0.08);   // 0,075 → 0,08
  assert.equal(catalogo.unidadeComercio(60, 12), 5);
});

test("produto certo não tem erro", () => {
  assert.deepEqual(catalogo.validar({ produtos: [produto()] }), []);
});

test("pega código repetido, preço com vírgula/negativo e unidade comércio errada", () => {
  const erros = catalogo.validar({
    produtos: [
      produto(),
      produto(),
      produto({ codigo: "0002", precos: { unidade: "12,50", embalagem: -1, embalagem_comercio: 82, unidade_comercio: 9.11 } }),
      produto({ codigo: "0003", precos: { unidade: 12, embalagem: 90, embalagem_comercio: 90, unidade_comercio: 9.11 } }),
    ],
  });
  assert.ok(erros.some((e) => e.includes("código repetido")));
  assert.ok(erros.some((e) => e.includes('"unidade" inválido')));
  assert.ok(erros.some((e) => e.includes('"embalagem" inválido')));
  assert.ok(erros.some((e) => e.includes("0003") && e.includes("devia ser 10")));
});

test("produto vendido só por unidade não pode ter preço de fardo", () => {
  const erros = catalogo.validar({
    produtos: [produto({ embalagem: null, precos: { unidade: 40, embalagem: 400, embalagem_comercio: null, unidade_comercio: 37 } })],
  });
  assert.equal(erros.length, 1);
  assert.match(erros[0], /só por unidade/);
});

test("corrigir recalcula a unidade comércio quando o preço do fardo muda", () => {
  const dados = { produtos: [produto({ precos: { unidade: 12, embalagem: 90, embalagem_comercio: 90, unidade_comercio: 9.11 } })] };
  const mudancas = catalogo.corrigir(dados);
  assert.equal(mudancas.length, 1);
  assert.equal(dados.produtos[0].precos.unidade_comercio, 10);
  assert.deepEqual(catalogo.validar(dados), []);
});

test("sem preço de unidade não existe unidade comércio (regra da Coca KS)", () => {
  const dados = { produtos: [produto({ precos: { unidade: null, embalagem: 90, embalagem_comercio: 82, unidade_comercio: 9.11 } })] };
  catalogo.corrigir(dados);
  assert.equal(dados.produtos[0].precos.unidade_comercio, null);
  assert.deepEqual(catalogo.validar(dados), []);
});
