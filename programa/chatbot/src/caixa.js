// Fila do caixa: os orçamentos de todos os computadores da loja, para o caixa receber em qualquer um.
// Quem manda e quem recebe é o programa da loja (pela chave); aqui só se guarda e se garante que
// um orçamento é recebido UMA vez, mesmo com dois caixas clicando juntos. Também guarda a separação no galpão.
"use strict";

const { diaLocal, doBanco, doWhatsApp, limitesDoDia, montarDoRobo } = require("./relatorios.js");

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
    banco.coluna("caixa", "entrega", "TEXT");      // { situacao, historico: [{ situacao, quem, em }] }
    banco.db.exec("CREATE TABLE IF NOT EXISTS relatorios_diarios (dia TEXT PRIMARY KEY, dados TEXT NOT NULL)");
    this.fechadoAte = "";      // último dia já conferido por fecharDias
  }

  ler(l) {
    const abrir = (t) => (t ? JSON.parse(t) : null);
    const dados = JSON.parse(l.dados);
    const [, numero] = l.uid.match(/^whatsapp-(\d+)-/) || [];
    const pedido = numero && this.banco.pedido(Number(numero));
    if (pedido && uidDoPedido(pedido) === l.uid) dados.whatsapp = doWhatsApp(pedido);      // quem conversou e quem aprovou
    return { ...l, dados, recebimento: abrir(l.recebimento), separacao: abrir(l.separacao), entrega: abrir(l.entrega) };
  }

  // um pedido só, de qualquer dia: { uid, orcamento, situacao, recebimento, separacao, entrega } ou null
  um(uid) {
    const l = this.banco.sql("SELECT * FROM caixa WHERE uid = ?").get(uid);
    if (l) { const { dados, ...resto } = this.ler(l); return { ...resto, orcamento: dados }; }
    const p = this.listar().pedidos.find((x) => x.uid === uid);
    return p ? { uid, orcamento: montarDoRobo(p), situacao: "esperando", recebimento: null, separacao: null, entrega: null } : null;
  }

  // quem marcou que saiu para entrega e que foi entregue
  anotarEntrega(uid, entrega) {
    if (!entrega || !Array.isArray(entrega.historico)) throw new Error("Entrega incompleta.");
    const guardou = this.banco.sql("UPDATE caixa SET entrega = ? WHERE uid = ?").run(JSON.stringify(entrega), uid).changes === 1;
    if (guardou) this.chegouAtrasado(...entrega.historico.map((h) => h.em));
    return guardou;
  }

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

  // ---------- relatório diário, só para o dono: fecha sozinho à meia-noite e fica guardado aqui ----------

  // Tudo o que foi feito, pago, cancelado, separado ou entregue entre dois horários (ms). Nada daqui é apagado.
  periodo(de, ate) {
    const horarios = [["dados", "$.criado_em"], ["recebimento", "$.em"], ["separacao", "$.em"], ["entrega", "$.historico[#-1].em"]].map(([coluna, onde]) => `json_extract(${coluna}, '${onde}')`);
    const entre = [new Date(de).toISOString(), new Date(ate).toISOString()];
    const lista = this.banco.sql(`SELECT * FROM caixa WHERE ${horarios.map((h) => `(${h} >= ? AND ${h} < ?)`).join(" OR ")} ORDER BY json_extract(dados, '$.criado_em')`).all(...horarios.flatMap(() => entre)).map((l) => this.ler(l));
    const dentro = (ms) => ms >= de && ms < ate;
    return { lista, pedidos: this.listar().pedidos.filter((p) => dentro(p.criado_em) || dentro(p.decidido_em)) };
  }

  // Dia fechado: o que foi guardado à meia-noite. Hoje: como está agora.
  relatorio(dia) {
    limitesDoDia(dia);
    const l = this.banco.sql("SELECT dados FROM relatorios_diarios WHERE dia = ?").get(dia);
    return l ? JSON.parse(l.dados) : doBanco(this, dia);
  }

  fecharDia(dia, agora) {
    const relatorio = doBanco(this, dia);
    if (relatorio.pedidos.length) this.banco.sql("INSERT OR REPLACE INTO relatorios_diarios (dia, dados) VALUES (?, ?)").run(dia, JSON.stringify({ ...relatorio, fechado_em: new Date(agora).toISOString() }));
  }

  // Guarda todos os dias que já terminaram, também os que passaram com o computador desligado. Chamado ao ligar e a cada minuto.
  fecharDias(agora = Date.now()) {
    const hoje = diaLocal(agora);
    const amanhaDe = (dia) => diaLocal(limitesDoDia(dia)[1]);
    if (this.fechadoAte && amanhaDe(this.fechadoAte) >= hoje) return;
    const ultimo = this.fechadoAte || this.banco.sql("SELECT MAX(dia) AS dia FROM relatorios_diarios").get().dia;
    const primeiro = this.banco.sql("SELECT MIN(json_extract(dados, '$.criado_em')) AS em FROM caixa").get().em;
    let dia = ultimo ? amanhaDe(ultimo) : primeiro ? diaLocal(Date.parse(primeiro)) : hoje;
    for (; dia < hoje; dia = amanhaDe(dia)) { this.fecharDia(dia, agora); this.fechadoAte = dia; }
  }

  // Um computador que estava sem rede mandou algo de um dia já fechado: refaz o relatório daquele dia.
  chegouAtrasado(...horarios) {
    const agora = Date.now();
    const dias = new Set(horarios.map((em) => Date.parse(em)).filter(Number.isFinite).map(diaLocal));
    for (const dia of dias) if (dia < diaLocal(agora) && (dia <= this.fechadoAte || this.banco.sql("SELECT 1 FROM relatorios_diarios WHERE dia = ?").get(dia))) this.fecharDia(dia, agora);
  }

  listarDias(limite = 400) {
    return this.banco.sql(`SELECT dia, json_extract(dados, '$.fechado_em') AS fechado_em, json_array_length(dados, '$.pedidos') AS pedidos, json_extract(dados, '$.resumo.vendas') AS vendas,
      json_extract(dados, '$.resumo.total_centavos') AS total_centavos FROM relatorios_diarios ORDER BY dia DESC LIMIT ?`).all(limite).map((l) => ({ ...l }));
  }

  // soSeNovo: veio do pedido do WhatsApp; não passa por cima do que já foi emitido (e talvez mudado) no programa.
  // Mudou os itens antes de receber: o galpão precisa saber. Quando a separação guarda os itens do papel, o programa
  // compara e mostra o que mudou; sem isso, o pedido volta para a lista.
  guardar({ uid, dados, soSeNovo = false }) {
    if (!/^[\w-]{8,80}$/.test(String(uid || ""))) throw new Error("Orçamento sem identificação.");
    if (!dados || !Array.isArray(dados.itens) || !Number.isInteger(dados.total_centavos) || dados.total_centavos < 0) throw new Error("Orçamento incompleto.");
    const novo = this.banco.sql("INSERT OR IGNORE INTO caixa (uid, dados, criado_em) VALUES (?, ?, ?)").run(uid, JSON.stringify(dados), Date.now()).changes === 1;
    if (novo) this.chegouAtrasado(dados.criado_em);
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
  // soSe: código de quem está pegando. Se outra pessoa já está separando, não passa (dois tocaram juntos). null = não confere.
  separar(uid, separacao, versao = null, soSe = null) {
    if (separacao && !["separando", "pronto", "devolvido"].includes(separacao.estado)) throw new Error("Situação inválida.");
    const guardou = this.banco.sql(`UPDATE caixa SET separacao = ? WHERE uid = ? AND situacao ${separacao && separacao.estado === "devolvido" ? "=" : "<>"} 'cancelado' AND ${NA_VERSAO}
      AND (? IS NULL OR separacao IS NULL OR json_extract(separacao, '$.estado') <> 'separando' OR json_extract(separacao, '$.quem.codigo') = ?)`)
      .run(separacao ? JSON.stringify(separacao) : null, uid, versao, versao, soSe, soSe).changes === 1;
    if (guardou && separacao) this.chegouAtrasado(separacao.em);
    return guardou;
  }

  // devolve false se já foi recebido, tirado da fila ou corrigido no meio
  decidir(uid, situacao, recebimento, versao = null) {
    if (!DECISOES.includes(situacao)) throw new Error("Situação inválida.");
    const guardou = this.banco.sql(`UPDATE caixa SET situacao = ?, recebimento = ?, decidido_em = ? WHERE uid = ? AND situacao = 'esperando' AND ${NA_VERSAO}`)
      .run(situacao, JSON.stringify(recebimento || {}), Date.now(), uid, versao, versao).changes === 1;
    if (guardou && recebimento) this.chegouAtrasado(recebimento.em);
    return guardou;
  }
}

module.exports = { FilaCaixa, uidDoPedido };
