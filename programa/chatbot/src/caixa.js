// Fila do caixa: os orçamentos de todos os computadores da loja, para o caixa receber em qualquer um.
// Quem manda e quem recebe é o programa da loja (pela chave); aqui só se guarda e se garante que
// um orçamento é recebido UMA vez, mesmo com dois caixas clicando juntos. Também guarda a separação no galpão.
"use strict";

const DIAS_VISIVEIS = 7;      // os já decididos continuam na resposta por estes dias
const DECISOES = ["recebido", "cancelado"];
// versao: a que a pessoa estava vendo. null = não confere (programa antigo ou pedido que ainda não tem versão).
const NA_VERSAO = "(? IS NULL OR COALESCE(json_extract(dados, '$.versao'), 1) = ?)";
const uidDoPedido = (p) => `whatsapp-${p.id}-${p.criado_em}`;

class FilaCaixa {
  constructor(banco) {
    this.banco = banco;
    banco.db.exec(`CREATE TABLE IF NOT EXISTS caixa (
      uid TEXT PRIMARY KEY, dados TEXT NOT NULL, situacao TEXT NOT NULL DEFAULT 'esperando', recebimento TEXT, separacao TEXT, criado_em INTEGER NOT NULL, decidido_em INTEGER)`);
    banco.db.exec("CREATE TABLE IF NOT EXISTS fechamentos (uid TEXT PRIMARY KEY, dados TEXT NOT NULL, em TEXT NOT NULL)");
  }

  ler(l) { return { ...l, dados: JSON.parse(l.dados), recebimento: l.recebimento ? JSON.parse(l.recebimento) : null, separacao: l.separacao ? JSON.parse(l.separacao) : null }; }

  // pedidos do WhatsApp aprovados e ainda não emitidos entram na fila sozinhos
  listar(agora = Date.now()) {
    const lista = this.banco.sql("SELECT * FROM caixa WHERE situacao = 'esperando' OR decidido_em > ? ORDER BY criado_em").all(agora - DIAS_VISIVEIS * 86400000).map((l) => this.ler(l));
    const existe = this.banco.sql("SELECT 1 FROM caixa WHERE uid = ?");
    const pedidos = this.banco.pedidosParaPrograma().map((p) => ({ ...p, uid: uidDoPedido(p) })).filter((p) => !existe.get(p.uid));
    return { lista, pedidos };
  }

  // ---------- fechamentos de todos os caixas, para o dono ----------

  guardarFechamento(f) {
    if (!f || !/^[\w-]{8,80}$/.test(String(f.uid || "")) || !f.resumo || Number.isNaN(Date.parse(f.em))) throw new Error("Fechamento incompleto.");
    this.banco.sql("INSERT OR IGNORE INTO fechamentos (uid, dados, em) VALUES (?, ?, ?)").run(f.uid, JSON.stringify(f), f.em);
  }

  listarFechamentos(limite = 200) {
    return this.banco.sql("SELECT dados FROM fechamentos ORDER BY em DESC LIMIT ?").all(limite).map((l) => JSON.parse(l.dados))
      .map((f) => ({ uid: f.uid, numero: f.numero, em: f.em, quem: f.quem, computador: f.computador, vendas: f.resumo.vendas, total_centavos: f.resumo.total_centavos, diferenca_centavos: f.diferenca_centavos }));
  }

  fechamento(uid) {
    const l = this.banco.sql("SELECT dados FROM fechamentos WHERE uid = ?").get(uid);
    return l ? JSON.parse(l.dados) : null;
  }

  // Tudo o que foi feito entre dois horários (ms), já decidido ou não: é a lista do dia para o dono. Nada daqui é apagado.
  periodo(de, ate) {
    const iso = (ms) => new Date(ms).toISOString();
    const lista = this.banco.sql("SELECT * FROM caixa WHERE json_extract(dados, '$.criado_em') >= ? AND json_extract(dados, '$.criado_em') < ? ORDER BY json_extract(dados, '$.criado_em')").all(iso(de), iso(ate)).map((l) => this.ler(l));
    return { lista, pedidos: this.listar().pedidos.filter((p) => p.criado_em >= de && p.criado_em < ate) };
  }

  // soSeNovo: veio do pedido do WhatsApp; não passa por cima do que já foi emitido (e talvez mudado) no programa.
  // Mudou os itens antes de receber: o galpão precisa saber. Quando a separação guarda os itens do papel, o programa
  // compara e mostra o que mudou; sem isso, o pedido volta para a lista.
  guardar({ uid, dados, soSeNovo = false }) {
    if (!/^[\w-]{8,80}$/.test(String(uid || ""))) throw new Error("Orçamento sem identificação.");
    if (!dados || !Array.isArray(dados.itens) || !Number.isInteger(dados.total_centavos) || dados.total_centavos < 0) throw new Error("Orçamento incompleto.");
    const novo = this.banco.sql("INSERT OR IGNORE INTO caixa (uid, dados, criado_em) VALUES (?, ?, ?)").run(uid, JSON.stringify(dados), Date.now()).changes === 1;
    if (novo || soSeNovo) return;
    const antes = this.ler(this.banco.sql("SELECT * FROM caixa WHERE uid = ?").get(uid));
    const lista = (d) => JSON.stringify(d.itens.map((i) => [i.codigo, i.modalidade, i.quantidade]));
    this.banco.sql("UPDATE caixa SET dados = ?, separacao = ? WHERE uid = ? AND situacao = 'esperando'")
      .run(JSON.stringify(dados), antes.separacao && (antes.separacao.itens || lista(antes.dados) === lista(dados)) ? JSON.stringify(antes.separacao) : null, uid);
  }

  // O vendedor corrigiu. false = já foi recebido, saiu da fila ou mudou no meio.
  corrigir(uid, dados, versao) {
    if (!dados || !Array.isArray(dados.itens) || !dados.itens.length || !Number.isInteger(dados.total_centavos) || dados.total_centavos < 0 || !Number.isInteger(versao)) throw new Error("Orçamento incompleto.");
    return this.banco.sql(`UPDATE caixa SET dados = ? WHERE uid = ? AND situacao = 'esperando' AND ${NA_VERSAO}`).run(JSON.stringify(dados), uid, versao, versao).changes === 1;
  }

  // separacao: { estado: "separando" | "pronto" | "devolvido" (cancelado), quem, em, versao, itens } ou null (voltou para a lista do galpão)
  separar(uid, separacao, versao = null) {
    if (separacao && !["separando", "pronto", "devolvido"].includes(separacao.estado)) throw new Error("Situação inválida.");
    return this.banco.sql(`UPDATE caixa SET separacao = ? WHERE uid = ? AND situacao ${separacao && separacao.estado === "devolvido" ? "=" : "<>"} 'cancelado' AND ${NA_VERSAO}`)
      .run(separacao ? JSON.stringify(separacao) : null, uid, versao, versao).changes === 1;
  }

  // devolve false se já foi recebido, tirado da fila ou corrigido no meio
  decidir(uid, situacao, recebimento, versao = null) {
    if (!DECISOES.includes(situacao)) throw new Error("Situação inválida.");
    return this.banco.sql(`UPDATE caixa SET situacao = ?, recebimento = ?, decidido_em = ? WHERE uid = ? AND situacao = 'esperando' AND ${NA_VERSAO}`)
      .run(situacao, JSON.stringify(recebimento || {}), Date.now(), uid, versao, versao).changes === 1;
  }
}

module.exports = { FilaCaixa, uidDoPedido };
