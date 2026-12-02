// Testes do leitor de lista (orçamento por lista), com o catálogo real da pasta data.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const LeitorLista = require("../tela/lista-leitor.js");
const dados = require("../../data/produtos_e_precos.json");

// EXATAMENTE o formato que a tela usa (igual ao produtoParaTela do consulta.js):
// tipo_embalagem/quantidade_embalagem em vez de "embalagem", preços em centavos numa lista
const MODALIDADES = [["UNIDADE_NORMAL", "unidade"], ["EMBALAGEM_NORMAL", "embalagem"], ["EMBALAGEM_COMERCIO", "embalagem_comercio"], ["UNIDADE_COMERCIO", "unidade_comercio"]];
const catalogo = dados.produtos.filter((p) => p.ativo).map((p) => ({
  codigo: p.codigo,
  nome: p.nome,
  marca: p.marca || "",
  volume: p.volume || "",
  codigo_barras: p.codigo_barras || "",
  categoria: p.categoria,
  so_unidade: p.embalagem === null,
  tipo_embalagem: p.embalagem === null ? "Unidade" : p.embalagem.tipo,
  quantidade_embalagem: p.embalagem === null ? 1 : p.embalagem.quantidade,
  precos: MODALIDADES.map(([modalidade, chave]) => ({
    modalidade,
    valor_centavos: p.precos[chave] === null ? null : Math.round(p.precos[chave] * 100),
    oculto: p.embalagem === null && modalidade.startsWith("EMBALAGEM"),
  })),
}));

function ler(linha, opcoes) {
  return LeitorLista.interpretar(linha, catalogo, opcoes)[0];
}

test("lê quantidade, embalagem e produto de cada linha", () => {
  const casos = [
    ["2 fardos coca 2l", 2, "EMBALAGEM_NORMAL", "0001"],
    ["uma duzia guarana 2l", 12, "EMBALAGEM_NORMAL", "0016"],
    ["3 heineken 269", 3, "EMBALAGEM_NORMAL", "0054"],
    ["2 amstel latao", 2, "EMBALAGEM_NORMAL", "0059"],
    ["0053", 1, "EMBALAGEM_NORMAL", "0053"],
    ["3 fardo de coca 2l", 3, "EMBALAGEM_NORMAL", "0001"],
  ];
  for (const [linha, quantidade, modalidade, codigo] of casos) {
    const lido = ler(linha);
    assert.equal(lido.situacao, "ok", linha);
    assert.equal(lido.quantidade, quantidade, linha);
    assert.equal(lido.modalidade, modalidade, linha);
    assert.equal(lido.produto.codigo, codigo, linha);
  }
});

test("quantidade no fim com x, unidade e preço de comércio", () => {
  assert.equal(ler("coca 2l x 4").quantidade, 4);
  assert.equal(ler("10 un coca 2l").modalidade, "UNIDADE_NORMAL");
  assert.equal(ler("4 coca 600 comercio").modalidade, "EMBALAGEM_COMERCIO");
  assert.equal(ler("4 coca 600", { comercio: true }).modalidade, "EMBALAGEM_COMERCIO");
  assert.equal(ler("4 coca 600", { embalagemPadrao: "UNIDADE" }).modalidade, "UNIDADE_NORMAL");
  // "skol 600": 600 é o tamanho, não a quantidade
  assert.equal(ler("skol 600").quantidade, 1);
});

test("fardo e pack do mesmo produto: vai no que a pessoa escreveu", () => {
  assert.equal(ler("3 fd heineken long neck").produto.codigo, "0581");
  assert.equal(ler("1 pack heineken long neck").produto.codigo, "0053");
});

test("empate de verdade pede para conferir; o que não existe não vira outro produto com certeza", () => {
  assert.equal(ler("1 cx brahma").situacao, "conferir");
  assert.equal(ler("1 vinho sangue de boi").situacao, "conferir");
  assert.equal(ler("2 pao de queijo").situacao, "nao-achou");
  assert.notEqual(ler("heineken lata x3").situacao, "ok");
});

test("separa as linhas e ignora marcadores e linhas vazias", () => {
  assert.deepEqual(LeitorLista.separarLinhas("- 2 coca\n\n• 3 fanta; 1 guarana\n"), ["2 coca", "3 fanta", "1 guarana"]);
});
