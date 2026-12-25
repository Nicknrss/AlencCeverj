// Funcionários da loja: a lista que vale para todos os computadores do programa. Quem confere senha e permissão é o
// programa (seguranca.js de lá), que guarda uma cópia para funcionar sem rede. Aqui só se guarda a lista e a versão.
"use strict";

const crypto = require("node:crypto");

const texto = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max;

function conferir(usuarios) {
  if (!Array.isArray(usuarios) || !usuarios.length || usuarios.length > 500) throw new Error("Lista de funcionários inválida.");
  for (const u of usuarios) {
    if (!u || !texto(u.id, 60) || !/^[A-Z0-9-]{1,10}$/.test(u.codigo) || !texto(u.nome, 100) || !Array.isArray(u.cargos) || !u.cargos.length || !u.cargos.every((c) => texto(c, 40))) throw new Error("Funcionário incompleto.");
  }
  for (const campo of ["id", "codigo"]) if (new Set(usuarios.map((u) => u[campo])).size !== usuarios.length) throw new Error("Há dois funcionários com o mesmo código.");
  if (!usuarios.some((u) => u.cargos.includes("Proprietário"))) throw new Error("A loja precisa de um proprietário.");
}

class Funcionarios {
  constructor(banco) {
    this.banco = banco;
    banco.db.exec("CREATE TABLE IF NOT EXISTS funcionarios (um INTEGER PRIMARY KEY CHECK (um = 1), lista TEXT NOT NULL, versao INTEGER NOT NULL, dados TEXT NOT NULL)");
  }

  // lista: identifica esta loja. versao 0 = ninguém mandou ainda.
  ler() {
    const l = this.banco.sql("SELECT lista, versao, dados FROM funcionarios").get();
    return l ? { lista: l.lista, versao: l.versao, usuarios: JSON.parse(l.dados) } : { lista: null, versao: 0, usuarios: [] };
  }

  // base: a versão em que a mudança foi feita. null = outro computador mudou antes.
  salvar({ base, usuarios }) {
    conferir(usuarios);
    const atual = this.ler();
    if (base !== atual.versao) return null;
    const nova = { lista: atual.lista || crypto.randomUUID(), versao: atual.versao + 1 };
    this.banco.sql("INSERT OR REPLACE INTO funcionarios (um, lista, versao, dados) VALUES (1, ?, ?, ?)").run(nova.lista, nova.versao, JSON.stringify(usuarios));
    return nova;
  }
}

module.exports = { Funcionarios, conferir };
