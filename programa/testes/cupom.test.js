// Testes do cupom térmico (nota do cliente e comanda de entrega) e do Pix.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const cupom = require("../cupom.js");
const { montarPix, pixDoOrcamento, crc16 } = require("../pix.js");

const BALCAO = {
  id: 7, tipo: "balcao", criado_em: "2026-12-02T15:30:00.000Z",
  atendente: { nome: "Maria", codigo: "002", cargo: "Caixa" }, cliente: "Joana", observacao: "",
  itens: [{ codigo: "0001", nome: "Coca-Cola 2L", descricao_modalidade: "Fardo c/ 9", quantidade: 2, preco_centavos: 9000, subtotal_centavos: 18000 }],
  subtotal_centavos: 18000, desconto: null, entrega: null, total_centavos: 18000,
};
const TELEVENDA = {
  ...BALCAO, id: 8, tipo: "televenda", cliente: "Seu Zé", situacao: "aberto",
  entrega: {
    cliente: "Seu Zé", telefone: "(61) 99999-0000", endereco: "Quadra 10 Conjunto B", numero: "12", bairro: "Sobradinho",
    complemento: "Casa dos fundos", referencia: "Perto da padaria", pagamento: "dinheiro", taxa_centavos: 500, troco_para_centavos: 20000,
  },
  total_centavos: 18500,
};
const PIX = { chave: "12345678000199", nome: "Loja Teste Ltda", cidade: "Brasília" };

function texto(linhas) {
  // junta com espaço: uma frase que quebrou em duas linhas do cupom continua inteira para o teste
  return linhas.map((l) => l.texto.trim()).join(" ");
}

test("Pix: mesmo código do sistema antigo (Python), com CRC certo", () => {
  assert.equal(montarPix(PIX, 17100, "ORC42"),
    "00020126360014br.gov.bcb.pix0114123456780001995204000053039865406171.005802BR5915LOJA TESTE LTDA6008BRASILIA62090505ORC4263045CAC");
  assert.equal(crc16("123456789"), "29B1");   // valor de referência do CRC16-CCITT
  assert.equal(pixDoOrcamento({ chave: "" }, BALCAO), null);
});

test("balcão: só a nota, com quem atendeu, total e QR do Pix", () => {
  const cupons = cupom.cuponsDo(BALCAO, { nomeLoja: "Cervejão Alencar", pix: "PIXTESTE" });
  assert.deepEqual(cupons.map((c) => c.nome), ["nota"]);
  const nota = texto(cupons[0].linhas);
  assert.match(nota, /Atendido por: Maria \(cód\. 002\)/);
  assert.match(nota, /TOTAL R\$\s180,00/);
  assert.ok(cupons[0].linhas.some((l) => l.estilo === "qrcode" && l.texto === "PIXTESTE"));
  for (const linha of cupons[0].linhas) if (linha.estilo !== "qrcode") assert.ok(linha.texto.length <= cupom.COLUNAS, linha.texto);
});

test("televendas: comanda de entrega + nota do cliente", () => {
  const cupons = cupom.cuponsDo(TELEVENDA, { nomeLoja: "Loja", pix: "PIXTESTE" });
  assert.deepEqual(cupons.map((c) => c.nome), ["comanda", "nota"]);
  const comanda = texto(cupons[0].linhas);
  assert.match(comanda, /COMANDA DE ENTREGA/);
  assert.match(comanda, /Seu Zé/);
  assert.match(comanda, /Quadra 10 Conjunto B, 12 — Sobradinho/);
  assert.match(comanda, /Perto da padaria/);
  assert.match(comanda, /troco para R\$\s200,00 \(levar R\$\s15,00\)/);
  assert.match(comanda, /Recebido por:/);
  // pagamento em dinheiro: a nota não leva QR do Pix
  assert.ok(!cupons[1].linhas.some((l) => l.estilo === "qrcode"));
  assert.match(texto(cupons[1].linhas), /Taxa de entrega/);
});

test("ESC/POS: acentos na tabela da impressora, QR nativo e um corte por cupom", () => {
  assert.deepEqual([...cupom.cp860("ção")], [0x87, 0x84, 0x6f]);
  const bytes = cupom.escpos(cupom.cuponsDo(TELEVENDA, { nomeLoja: "Loja", pix: null }));
  const cortes = bytes.toString("latin1").split("\x1dV\x01").length - 1;
  assert.equal(cortes, 2);
  assert.equal(bytes[0], 0x1b);   // ESC @ no começo
});
