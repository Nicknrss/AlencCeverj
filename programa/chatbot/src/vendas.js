// Resultado de cada negociação (vendeu ou não vendeu, por quê e quem atendeu) e o relatório do dono.
// Cada negociação conta uma vez: se o cliente desistiu e voltou a comprar em até 3 dias, vale só a venda.
"use strict";

const HORA = 3600000;
const DIA = 24 * HORA;
const ESPERANDO_CLIENTE = ["duvida", "quantidade", "embalagem", "mais", "telefone", "nome", "receita", "confirmar", "entrega", "endereco", "pagamento"];
const MAXIMO = 5000;

class Vendas {
  constructor({ banco, motivos }) {
    Object.assign(this, { banco, motivos });
    banco.db.exec(`CREATE TABLE IF NOT EXISTS vendas (
      id INTEGER PRIMARY KEY, conversa_id TEXT NOT NULL, pedido_id INTEGER UNIQUE, cliente TEXT NOT NULL,
      vendedor TEXT, -- vazio: o robô atendeu sozinho
      vendeu INTEGER NOT NULL, motivo TEXT, valor_centavos INTEGER NOT NULL DEFAULT 0, em INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS vendas_em ON vendas(em);
      CREATE INDEX IF NOT EXISTS vendas_conversa ON vendas(conversa_id, em);`);
  }

  registrar({ conversaId, vendedor = null, vendeu, motivo = null, valor = 0, pedidoId = null }, agora = Date.now()) {
    const conversa = this.banco.conversa(conversaId);
    if (!conversa || conversa.canal === "teste") return;
    this.banco.sql("DELETE FROM vendas WHERE conversa_id = ? AND vendeu = 0 AND em > ?").run(conversaId, agora - 3 * DIA);
    this.banco.sql("INSERT INTO vendas (conversa_id, pedido_id, cliente, vendedor, vendeu, motivo, valor_centavos, em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(conversaId, pedidoId, conversa.nome || conversa.telefone || "Cliente do WhatsApp", vendedor, Number(vendeu), vendeu ? null : motivo, vendeu ? valor : 0, agora);
  }

  // o vendedor terminou a conversa e disse como foi
  informar(conversaId, { resultado, motivo, valor }, vendedor) {
    if (resultado === undefined || resultado === "nenhum") return;
    if (resultado === "vendeu") {
      if (!Number.isInteger(valor) || valor < 1 || valor > 100000000) throw new Error("Digite o valor da venda.");
      this.registrar({ conversaId, vendedor, vendeu: true, valor });
    } else if (resultado === "nao_vendeu") {
      if (!this.motivos.includes(motivo)) throw new Error("Escolha por que não vendeu.");
      this.registrar({ conversaId, vendedor, vendeu: false, motivo });
    } else throw new Error("Resultado inválido.");
  }

  // já tem resultado desta conversa há pouco? então o painel não pergunta de novo
  registradaHaPouco(conversaId) {
    return this.banco.sql("SELECT COUNT(*) AS n FROM vendas WHERE conversa_id = ? AND em > ?").get(conversaId, Date.now() - 2 * HORA).n > 0;
  }

  // pedido no meio e cliente quieto há 24 horas
  registrarParadas(agora = Date.now()) {
    const paradas = this.banco.sql(`SELECT id, estado, responsavel FROM conversas c WHERE atualizado_em < ? AND atualizado_em > ?
      AND NOT EXISTS (SELECT 1 FROM vendas v WHERE v.conversa_id = c.id AND v.em > c.atualizado_em)`).all(agora - DIA, agora - 7 * DIA);
    for (const c of paradas) {
      const estado = JSON.parse(c.estado);
      if (ESPERANDO_CLIENTE.includes(estado.etapa) && (estado.itens || []).length) this.registrar({ conversaId: c.id, vendedor: c.responsavel, vendeu: false, motivo: "Parou de responder" }, agora);
    }
  }

  relatorio(de, ate) {
    if (!Number.isFinite(de) || !Number.isFinite(ate) || de >= ate) throw new Error("Período inválido.");
    const linhas = this.banco.sql("SELECT conversa_id, pedido_id, cliente, vendedor, vendeu, motivo, valor_centavos, em FROM vendas WHERE em >= ? AND em < ? ORDER BY em DESC").all(de, ate);
    const novo = (nome) => ({ nome, vendas: 0, valor_centavos: 0, perdidas: 0, motivos: {} });
    const equipe = new Map(this.banco.sql("SELECT nome FROM usuarios WHERE papel = 'vendedor' ORDER BY nome").all().map((u) => [u.nome, novo(u.nome)]));
    const robo = novo(null);
    const total = novo(null);
    for (const l of linhas) {
      if (l.vendedor && !equipe.has(l.vendedor)) equipe.set(l.vendedor, novo(l.vendedor));
      for (const alvo of [total, l.vendedor ? equipe.get(l.vendedor) : robo]) {
        if (l.vendeu) { alvo.vendas += 1; alvo.valor_centavos += l.valor_centavos; } else { alvo.perdidas += 1; alvo.motivos[l.motivo] = (alvo.motivos[l.motivo] || 0) + 1; }
      }
    }
    return { equipe: [...equipe.values()], robo, total, linhas: linhas.slice(0, MAXIMO) };
  }
}

module.exports = { Vendas };
