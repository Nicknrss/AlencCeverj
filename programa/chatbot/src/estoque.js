// Estoque da loja, contado sempre em UNIDADES (a tela converte fardo e caixa). Só a chefia mexe.
// Por enquanto é só controle: não baixa na venda nem impede de vender.
"use strict";

const TIPOS = ["entrada", "saida", "contagem"];
const MAXIMO = 10000000;
const limpar = (t, n) => String(t || "").trim().replace(/\s+/g, " ").slice(0, n);

class Estoque {
  constructor(banco) {
    this.banco = banco;
    banco.db.exec(`CREATE TABLE IF NOT EXISTS estoque (codigo TEXT PRIMARY KEY, quantidade INTEGER NOT NULL, minimo INTEGER);
      CREATE TABLE IF NOT EXISTS estoque_movimentos (
        id INTEGER PRIMARY KEY, uid TEXT NOT NULL UNIQUE, codigo TEXT NOT NULL, nome TEXT NOT NULL, tipo TEXT NOT NULL,
        quantidade INTEGER NOT NULL, antes INTEGER NOT NULL, depois INTEGER NOT NULL, motivo TEXT NOT NULL, quem TEXT NOT NULL, em TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS estoque_do_produto ON estoque_movimentos(codigo, id);`);
  }

  listar() { return this.banco.sql("SELECT codigo, quantidade, minimo FROM estoque").all().map((l) => ({ ...l })); }

  movimentos(codigo = null, limite = 100) {
    return this.banco.sql("SELECT * FROM estoque_movimentos WHERE ? IS NULL OR codigo = ? ORDER BY id DESC LIMIT ?").all(codigo, codigo, limite)
      .map((m) => ({ ...m, quem: JSON.parse(m.quem) }));
  }

  // uid: a rede falhou e o programa mandou de novo? Não soma duas vezes.
  movimentar({ uid, codigo, nome, tipo, quantidade, motivo, quem }) {
    if (!/^[\w-]{8,80}$/.test(String(uid || "")) || !limpar(codigo, 20)) throw new Error("Movimento incompleto.");
    if (!TIPOS.includes(tipo)) throw new Error("Escolha entrada, saída ou contagem.");
    if (!Number.isInteger(quantidade) || quantidade > MAXIMO || quantidade < (tipo === "contagem" ? 0 : 1)) throw new Error("Quantidade inválida.");
    if (!quem || !quem.nome) throw new Error("Falta quem mexeu no estoque.");
    if (tipo === "saida" && !limpar(motivo, 120)) throw new Error("Diga o motivo da saída.");
    if (this.banco.sql("SELECT 1 FROM estoque_movimentos WHERE uid = ?").get(uid)) return this.de(codigo);
    const { quantidade: antes } = this.de(codigo);
    const depois = tipo === "contagem" ? quantidade : tipo === "entrada" ? antes + quantidade : antes - quantidade;
    if (depois < 0) throw new Error(`Só há ${antes} no estoque.`);
    this.banco.db.exec("BEGIN IMMEDIATE");
    try {
      this.banco.sql("INSERT INTO estoque (codigo, quantidade) VALUES (?, ?) ON CONFLICT(codigo) DO UPDATE SET quantidade = excluded.quantidade").run(codigo, depois);
      this.banco.sql("INSERT INTO estoque_movimentos (uid, codigo, nome, tipo, quantidade, antes, depois, motivo, quem, em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(uid, codigo, limpar(nome, 120), tipo, quantidade, antes, depois, limpar(motivo, 120), JSON.stringify({ nome: limpar(quem.nome, 60), codigo: limpar(quem.codigo, 20) }), new Date().toISOString());
      this.banco.db.exec("COMMIT");
    } catch (erro) { this.banco.db.exec("ROLLBACK"); throw erro; }
    return this.de(codigo);
  }

  // avisa quando ficar com este tanto ou menos. null = não avisa
  definirMinimo({ codigo, minimo }) {
    if (!limpar(codigo, 20) || !(minimo === null || (Number.isInteger(minimo) && minimo >= 0 && minimo <= MAXIMO))) throw new Error("Quantidade mínima inválida.");
    this.banco.sql("INSERT INTO estoque (codigo, quantidade, minimo) VALUES (?, 0, ?) ON CONFLICT(codigo) DO UPDATE SET minimo = excluded.minimo").run(codigo, minimo);
    return this.de(codigo);
  }

  de(codigo) { const l = this.banco.sql("SELECT codigo, quantidade, minimo FROM estoque WHERE codigo = ?").get(codigo); return l ? { ...l } : { codigo, quantidade: 0, minimo: null }; }
}

module.exports = { Estoque };
