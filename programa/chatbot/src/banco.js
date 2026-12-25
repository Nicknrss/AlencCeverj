// Tudo o que o robô guarda, num arquivo só (dados/<loja>/banco.sqlite): conversas, mensagens,
// pedidos, quem acessa o painel e as opções. Usa o SQLite que já vem no Node.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const TABELAS = `
CREATE TABLE IF NOT EXISTS config (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS usuarios (id INTEGER PRIMARY KEY, nome TEXT NOT NULL UNIQUE COLLATE NOCASE, senha TEXT NOT NULL, papel TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessoes (token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, expira_em INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS conversas (
  id TEXT PRIMARY KEY, canal TEXT NOT NULL, nome TEXT NOT NULL DEFAULT '', telefone TEXT NOT NULL DEFAULT '',
  modo TEXT NOT NULL DEFAULT 'robo', pausado_ate INTEGER, atencao TEXT, comercio INTEGER NOT NULL DEFAULT 0,
  nao_lidas INTEGER NOT NULL DEFAULT 0, estado TEXT NOT NULL DEFAULT '{}', atualizado_em INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mensagens (
  id INTEGER PRIMARY KEY, conversa_id TEXT NOT NULL REFERENCES conversas(id) ON DELETE CASCADE, externo_id TEXT UNIQUE,
  autor TEXT NOT NULL, quem TEXT, tipo TEXT NOT NULL, texto TEXT NOT NULL, pendente INTEGER NOT NULL DEFAULT 0, criado_em INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS mensagens_conversa ON mensagens(conversa_id, id);
CREATE TABLE IF NOT EXISTS pedidos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, conversa_id TEXT NOT NULL, cliente TEXT NOT NULL, telefone TEXT NOT NULL,
  itens TEXT NOT NULL, subtotal_centavos INTEGER NOT NULL, taxa_centavos INTEGER, entrega TEXT NOT NULL,
  situacao TEXT NOT NULL, quem TEXT, no_programa INTEGER NOT NULL DEFAULT 0, criado_em INTEGER NOT NULL, decidido_em INTEGER);
`;

const SO_AUDIO = "(EXISTS (SELECT 1 FROM mensagens a WHERE a.conversa_id = c.id AND a.autor = 'cliente' AND a.tipo = 'audio') AND NOT EXISTS (SELECT 1 FROM mensagens t WHERE t.conversa_id = c.id AND t.autor = 'cliente' AND t.tipo = 'texto'))";

class Banco {
  constructor(arquivo) {
    if (arquivo !== ":memory:") fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    this.db = new DatabaseSync(arquivo);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.db.exec(TABELAS);
    // quem já usava: a coluna é nova e "atendente" passou a se chamar "vendedor"
    if (!this.db.prepare("PRAGMA table_info(conversas)").all().some((c) => c.name === "responsavel")) this.db.exec("ALTER TABLE conversas ADD COLUMN responsavel TEXT");
    this.coluna("conversas", "prioridade", "TEXT NOT NULL DEFAULT 'verde'");      // verde, amarela ou vermelha
    this.coluna("conversas", "atencao_em", "INTEGER");                             // desde quando espera uma pessoa
    this.coluna("pedidos", "atendente", "TEXT");                                   // quem conversou (quem aprovou fica em "quem")
    this.db.exec("UPDATE usuarios SET papel = 'vendedor' WHERE papel = 'atendente'");
    this.consultas = new Map();
  }

  coluna(tabela, nome, tipo) {
    if (!this.db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === nome)) this.db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${nome} ${tipo}`);
  }

  sql(texto) {
    if (!this.consultas.has(texto)) this.consultas.set(texto, this.db.prepare(texto));
    return this.consultas.get(texto);
  }

  fechar() { this.db.close(); }

  // ---------- opções ----------
  lerConfig(chave, padrao = null) {
    const linha = this.sql("SELECT valor FROM config WHERE chave = ?").get(chave);
    return linha ? JSON.parse(linha.valor) : padrao;
  }

  gravarConfig(chave, valor) {
    this.sql("INSERT INTO config VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").run(chave, JSON.stringify(valor));
  }

  // ---------- conversas ----------
  conversa(id) {
    const c = this.sql("SELECT * FROM conversas WHERE id = ?").get(id);
    return c ? { ...c, comercio: Boolean(c.comercio), estado: JSON.parse(c.estado) } : null;
  }

  abrirConversa({ id, canal, nome = "", telefone = "" }) {
    this.sql(`INSERT INTO conversas (id, canal, nome, telefone, atualizado_em) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET nome = CASE WHEN excluded.nome <> '' THEN excluded.nome ELSE nome END,
        telefone = CASE WHEN excluded.telefone <> '' THEN excluded.telefone ELSE telefone END`).run(id, canal, nome, telefone, Date.now());
    return this.conversa(id);
  }

  mudarConversa(id, mudancas) {
    const permitidas = ["modo", "pausado_ate", "atencao", "prioridade", "responsavel", "comercio", "nao_lidas", "estado", "atualizado_em"];
    for (const [chave, valor] of Object.entries(mudancas)) {
      if (!permitidas.includes(chave)) throw new Error(`Campo inválido: ${chave}`);
      const v = chave === "estado" ? JSON.stringify(valor) : typeof valor === "boolean" ? Number(valor) : valor;
      this.sql(`UPDATE conversas SET ${chave} = ? WHERE id = ?`).run(v, id);
      // o relógio da espera começa quando alguém passa a ser chamado e não reinicia se o motivo mudar
      if (chave === "atencao") this.sql("UPDATE conversas SET atencao_em = CASE WHEN ? IS NULL THEN NULL ELSE COALESCE(atencao_em, ?) END WHERE id = ?").run(v, Date.now(), id);
    }
  }

  // Só mandou áudio até hoje, nunca escreveu: pode não saber ler nem escrever. Escreveu uma vez, deixa de valer.
  soAudio(id) { return Boolean(this.sql(`SELECT ${SO_AUDIO} AS sim FROM conversas c WHERE c.id = ?`).get(id)?.sim); }

  listarConversas() {
    return this.sql(`SELECT ${SO_AUDIO} AS so_audio, c.id, c.canal, c.nome, c.telefone, c.modo, c.atencao, c.atencao_em, c.prioridade, c.responsavel, c.nao_lidas, c.atualizado_em,
      (SELECT texto FROM mensagens m WHERE m.conversa_id = c.id ORDER BY m.id DESC LIMIT 1) AS ultima
      FROM conversas c ORDER BY (c.atencao IS NOT NULL) DESC,
      CASE WHEN c.atencao IS NULL THEN 3 WHEN c.prioridade = 'vermelha' THEN 0 WHEN c.prioridade = 'amarela' THEN 1 ELSE 2 END, c.atencao_em, c.atualizado_em DESC LIMIT 200`).all();
  }

  // ---------- mensagens ----------
  // Devolve o id, ou null se a mensagem já tinha chegado (o WhatsApp às vezes repete).
  gravarMensagem({ conversaId, externoId = null, autor, quem = null, tipo = "texto", texto, pendente = false }) {
    const agora = Date.now();
    const r = this.sql(`INSERT OR IGNORE INTO mensagens (conversa_id, externo_id, autor, quem, tipo, texto, pendente, criado_em)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(conversaId, externoId, autor, quem, tipo, texto, Number(pendente), agora);
    if (!r.changes) return null;
    this.sql(`UPDATE conversas SET atualizado_em = ?, nao_lidas = nao_lidas + ? WHERE id = ?`).run(agora, autor === "cliente" ? 1 : 0, conversaId);
    return Number(r.lastInsertRowid);
  }

  mudarTexto(id, texto) { this.sql("UPDATE mensagens SET texto = ? WHERE id = ?").run(texto, id); }

  mensagens(conversaId, limite = 100) {
    return this.sql("SELECT * FROM mensagens WHERE conversa_id = ? ORDER BY id DESC LIMIT ?").all(conversaId, limite).reverse();
  }

  pendentes(conversaId) {
    return this.sql("SELECT * FROM mensagens WHERE conversa_id = ? AND pendente = 1 ORDER BY id").all(conversaId);
  }

  resolver(ids) { for (const id of ids) this.sql("UPDATE mensagens SET pendente = 0 WHERE id = ?").run(id); }

  conversasComPendentes(desde) {
    this.sql("UPDATE mensagens SET pendente = 0 WHERE pendente = 1 AND criado_em < ?").run(desde);
    return this.sql("SELECT DISTINCT conversa_id AS id FROM mensagens WHERE pendente = 1").all().map((l) => l.id);
  }

  enviadasPeloRobo(conversaId, desde) {
    return this.sql("SELECT COUNT(*) AS n FROM mensagens WHERE conversa_id = ? AND autor = 'robo' AND criado_em > ?").get(conversaId, desde).n;
  }

  // ---------- pedidos ----------
  lerPedido(p) {
    return p ? { ...p, itens: JSON.parse(p.itens), entrega: JSON.parse(p.entrega), no_programa: Boolean(p.no_programa) } : null;
  }

  criarPedido({ conversaId, cliente, telefone, itens, subtotal, taxa, entrega }) {
    const r = this.sql(`INSERT INTO pedidos (conversa_id, cliente, telefone, itens, subtotal_centavos, taxa_centavos, entrega, situacao, criado_em)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'aguardando', ?)`).run(conversaId, cliente, telefone, JSON.stringify(itens), subtotal, taxa, JSON.stringify(entrega), Date.now());
    return this.pedido(Number(r.lastInsertRowid));
  }

  pedido(id) { return this.lerPedido(this.sql("SELECT * FROM pedidos WHERE id = ?").get(id)); }

  // Só decide pedido que ainda está aguardando: dois celulares clicando juntos não aprovam duas vezes.
  decidirPedido(id, situacao, quem, taxa, atendente = null) {
    const r = this.sql(`UPDATE pedidos SET situacao = ?, quem = ?, taxa_centavos = ?, atendente = ?, decidido_em = ? WHERE id = ? AND situacao = 'aguardando'`)
      .run(situacao, quem, taxa, atendente, Date.now(), id);
    return r.changes === 1;
  }

  listarPedidos(limite = 100) {
    return this.sql("SELECT * FROM pedidos ORDER BY (situacao = 'aguardando') DESC, id DESC LIMIT ?").all(limite).map((p) => this.lerPedido(p));
  }

  pedidosParaPrograma() {
    return this.sql("SELECT * FROM pedidos WHERE situacao = 'aprovado' AND no_programa = 0 ORDER BY id").all().map((p) => this.lerPedido(p));
  }

  marcarNoPrograma(id) {
    return this.sql("UPDATE pedidos SET no_programa = 1 WHERE id = ? AND situacao = 'aprovado'").run(id).changes === 1;
  }
}

module.exports = { Banco };
