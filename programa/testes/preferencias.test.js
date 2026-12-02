// Testes das preferências (tema, nome da loja, intervalo) e do token guardado criptografado.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Preferencias } = require("../preferencias.js");

// "criptografia" de mentira: inverte o texto (no programa é o safeStorage do Windows)
const cripto = {
  disponivel: () => true,
  cifrar: (texto) => Buffer.from([...texto].reverse().join("")),
  decifrar: (buffer) => [...buffer.toString()].reverse().join(""),
};

test("guarda tema, nome e intervalo; recusa valores inválidos", () => {
  const arquivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "alenc-pref-")), "preferencias.json");
  const pref = new Preferencias(arquivo, { nomeLoja: "Loja", intervaloMinutos: 1 }, cripto);
  assert.equal(pref.obter().tema, "sistema");
  assert.equal(pref.obter().intervaloMinutos, 1);
  assert.equal(pref.obter().impressoraCupom, "");
  pref.salvar({ tema: "escuro", nomeLoja: " Cervejão ", intervaloMinutos: 5 });
  assert.equal(pref.obter().tema, "escuro");
  assert.equal(pref.obter().nomeLoja, "Cervejão");
  assert.throws(() => pref.salvar({ tema: "roxo" }), /Tema inválido/);
  assert.throws(() => pref.salvar({ intervaloMinutos: 0 }), /1 a 60/);
});

test("o token fica criptografado no arquivo", () => {
  const arquivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "alenc-pref-")), "preferencias.json");
  const pref = new Preferencias(arquivo, { nomeLoja: "", intervaloMinutos: 1 }, cripto);
  const token = "github_pat_ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  assert.throws(() => pref.definirToken("senha123"), /não parece um token/);
  pref.definirToken(token);
  assert.ok(!fs.readFileSync(arquivo, "utf8").includes(token));
  assert.equal(pref.token(), token);
  assert.equal(pref.obter().tokenConfigurado, true);
  pref.removerToken();
  assert.equal(pref.token(), null);
});
