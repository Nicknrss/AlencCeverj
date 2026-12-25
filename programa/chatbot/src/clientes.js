// Cadastro de clientes: nome, endereço e observação, para o robô não perguntar tudo de novo a cada pedido.
"use strict";

// O WhatsApp às vezes traz o número sem o 9 da frente: guarda por DDD + 8 últimos números.
// Conversa sem telefone (teste, ou número escondido pelo WhatsApp) usa o próprio id.
function chaveDe({ id = "", telefone = "" }) {
  const n = String(telefone || "").replace(/\D/g, "");
  if (n.length < 10) return id ? `conversa:${id}` : "";
  const nacional = n.length > 11 && n.startsWith("55") ? n.slice(2) : n;
  return nacional.length === 10 || nacional.length === 11 ? nacional.slice(0, 2) + nacional.slice(-8) : n;
}

const limpo = (texto, max) => String(texto || "").replace(/\s+/g, " ").trim().slice(0, max);

class Clientes {
  constructor(banco) {
    this.banco = banco;
    banco.db.exec(`CREATE TABLE IF NOT EXISTS clientes (chave TEXT PRIMARY KEY, nome TEXT NOT NULL, telefone TEXT NOT NULL DEFAULT '',
      endereco TEXT NOT NULL DEFAULT '', observacao TEXT NOT NULL DEFAULT '', atualizado_em INTEGER NOT NULL)`);
  }

  // conversa: { id, telefone }
  de(conversa) { return this.banco.sql("SELECT * FROM clientes WHERE chave = ?").get(chaveDe(conversa)) || null; }

  listar() {
    const pedidos = new Map();
    for (const p of this.banco.sql("SELECT conversa_id AS id, telefone, COUNT(*) AS n, MAX(criado_em) AS ultimo FROM pedidos WHERE situacao = 'aprovado' GROUP BY conversa_id, telefone").all()) {
      const antes = pedidos.get(chaveDe(p)) || { n: 0, ultimo: 0 };
      pedidos.set(chaveDe(p), { n: antes.n + p.n, ultimo: Math.max(antes.ultimo, p.ultimo) });
    }
    return this.banco.sql("SELECT * FROM clientes ORDER BY nome COLLATE NOCASE").all().map((c) => ({ ...c, pedidos: pedidos.get(c.chave)?.n || 0, ultimoPedido: pedidos.get(c.chave)?.ultimo || null }));
  }

  // campos que não vierem ficam como estavam
  salvar(conversa, dados) {
    const chave = chaveDe(conversa);
    if (!chave) throw new Error("Digite o telefone com DDD.");
    return this.gravar(chave, this.de(conversa) || {}, conversa.telefone, dados);
  }

  mudar(chave, dados) {
    const antes = this.banco.sql("SELECT * FROM clientes WHERE chave = ?").get(chave);
    if (!antes) throw new Error("Este cadastro não existe mais.");
    return this.gravar(chave, antes, antes.telefone, dados);
  }

  gravar(chave, antes, numero, dados) {
    const pega = (campo, max) => (dados[campo] === undefined ? antes[campo] || "" : limpo(dados[campo], max));
    const nome = pega("nome", 60);
    if (nome.length < 2) throw new Error("Digite o nome do cliente.");
    const digitos = String(numero || "").replace(/\D/g, "");
    const telefone = digitos.length === 10 || digitos.length === 11 ? `55${digitos}` : digitos;
    this.banco.sql(`INSERT INTO clientes VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(chave) DO UPDATE SET
      nome = excluded.nome, endereco = excluded.endereco, observacao = excluded.observacao, atualizado_em = excluded.atualizado_em`)
      .run(chave, nome, telefone, pega("endereco", 300), pega("observacao", 300), Date.now());
    return this.banco.sql("SELECT * FROM clientes WHERE chave = ?").get(chave);
  }

  remover(chave) { this.banco.sql("DELETE FROM clientes WHERE chave = ?").run(chave); }
}

module.exports = { Clientes, chaveDe };
