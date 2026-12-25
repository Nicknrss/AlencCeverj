// Testes da ligação com o robô do WhatsApp.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { RoboWhatsapp, limparEndereco } = require("../robo.js");
const { Preferencias } = require("../preferencias.js");

const ligacao = { endereco: "http://robo:3210", chave: "segredo" };

test("busca os pedidos com a chave e avisa quando foram emitidos", async () => {
  const chamadas = [];
  const robo = new RoboWhatsapp({ obter: () => ligacao, buscar: async (url, o) => { chamadas.push([o.method, url, o.headers.Authorization]); return Response.json({ pedidos: [{ id: 7 }] }); } });
  assert.deepEqual(await robo.pedidos(), [{ id: 7 }]);
  await robo.recebido(7);
  assert.deepEqual(chamadas, [["GET", "http://robo:3210/programa/pedidos", "Bearer segredo"], ["POST", "http://robo:3210/programa/pedidos/7/recebido", "Bearer segredo"]]);
  assert.throws(() => robo.recebido("7/../x"), /inválido/);
});

test("mensagens claras quando algo está errado", async () => {
  const com = (buscar, obter = () => ligacao) => new RoboWhatsapp({ obter, buscar }).pedidos();
  await assert.rejects(com(null, () => null), /Configure o robô/);
  await assert.rejects(com(async () => { throw new Error("x"); }), /Não consegui falar/);
  await assert.rejects(com(async () => new Response("{}", { status: 401 })), /chave/);
  await assert.rejects(com(async () => Response.json({})), /não parece ser o robô/);
});

test("endereço é conferido e a chave fica criptografada", () => {
  assert.equal(limparEndereco(" http://192.168.0.10:3210/ajustes "), "http://192.168.0.10:3210");
  assert.equal(limparEndereco("https://loja.exemplo.com.br/"), "https://loja.exemplo.com.br");
  for (const e of ["http://loja.exemplo.com.br", "http://200.10.20.30:3210"]) assert.throws(() => limparEndereco(e), /https/);
  for (const ruim of ["", "192.168.0.10", "file:///c:/x"]) assert.throws(() => limparEndereco(ruim), /ndereço/);
  const arquivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "alenc-robo-")), "preferencias.json");
  const cripto = { disponivel: () => true, cifrar: (t) => Buffer.from([...t].reverse().join("")), decifrar: (b) => [...b.toString()].reverse().join("") };
  const pref = new Preferencias(arquivo, { nomeLoja: "", intervaloMinutos: 1 }, cripto);
  assert.equal(pref.robo(), null);
  pref.salvarRobo({ endereco: "http://192.168.0.10:3210", chave: "chave-do-robo-123" });
  assert.equal(fs.readFileSync(arquivo, "utf8").includes("chave-do-robo-123"), false);
  assert.deepEqual(pref.robo(), { endereco: "http://192.168.0.10:3210", chave: "chave-do-robo-123" });
  assert.equal(pref.obter().robo.chave, undefined);
  pref.salvarRobo({ endereco: "http://10.0.0.2:3210", chave: "" });
  assert.equal(pref.robo().chave, "chave-do-robo-123");
  pref.salvarRobo({ endereco: "", chave: "" });
  assert.equal(pref.robo(), null);
});
