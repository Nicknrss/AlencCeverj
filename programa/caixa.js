// Abas Caixa e Galpão: a fila dos orçamentos feitos pelos vendedores e pelo chatbot. O galpão separa
// (os marcados com "galpao": entregas, chatbot e o que o vendedor mandar) e o caixa recebe.
//
// - Todo orçamento novo entra na fila (orcamento.caixa = { situacao, enviado }).
// - Com o chatbot em uso na loja, a fila fica no computador dele e aparece em todos os outros. Cada
//   programa manda os seus orçamentos para lá; se a rede falhar, tenta de novo sozinho.
// - Sem chatbot, a fila é só a deste computador.
// - Receber confere na fila da loja: dois caixas não recebem o mesmo orçamento.

"use strict";

const { PAGAMENTOS, montarDoRobo, versaoDe, resumoDosItens, correcaoDo, entregaDe } = require("./orcamentos.js");
const { relatorioDoDia } = require("./chatbot/src/relatorios.js");

const MUDOU = "Este orçamento foi corrigido agora. Confira os itens e o valor novo.";
const JA_FOI = "Este orçamento já foi recebido ou saiu da fila.";

class Caixa {
  // robo: RoboWhatsapp; dividida(): a loja usa a fila do computador do chatbot?; computador: nome deste
  constructor({ orcamentos, robo, dividida, computador = "" }) {
    Object.assign(this, { orcamentos, robo, dividida, computador });
    this.fila = { lista: [], pedidos: [] };       // a última que veio da loja
    this.andando = null;
  }

  sincronizar() {
    this.andando = this.andando || this.trocar().finally(() => { this.andando = null; });
    return this.andando;
  }

  async trocar() {
    if (!this.dividida()) { this.fila = { lista: [], pedidos: [] }; return; }
    for (const o of this.orcamentos.listar().filter((x) => x.caixa && !x.caixa.enviado)) await this.mandar(o);
    for (const o of this.orcamentos.listar().filter((x) => x.caixa && x.caixa.enviado && x.caixa.entregaEnviada === false)) {
      if (await this.robo.entregaNoCaixa(o.uid, entregaDe(o))) this.orcamentos.anotarCaixa(o.uid, { entregaEnviada: true });
    }
    this.fila = await this.robo.filaDoCaixa();
    // o que foi recebido em outro computador aparece no histórico deste
    const daqui = new Map(this.orcamentos.listar().map((o) => [o.uid, o]));
    for (const l of this.fila.lista) {
      const meu = daqui.get(l.uid);
      if (meu && meu.caixa && meu.caixa.enviado && versaoDe(meu) !== versaoDe(l.dados)) this.orcamentos.trocarVersao(l.uid, l.dados);      // corrigido em outro computador
      this.orcamentos.anotarCaixa(l.uid, l.situacao === "esperando" ? { separacao: l.separacao } : { situacao: l.situacao, recebimento: l.recebimento, separacao: l.separacao, enviado: true });
    }
  }

  async mandar(o) {
    const { caixa, ...dados } = o;
    await this.robo.mandarParaCaixa(o.uid, { ...dados, computador: this.computador });
    if (caixa.separacao) await this.robo.separarNoGalpao(o.uid, caixa.separacao);
    if (caixa.situacao !== "esperando") await this.robo.decidirNoCaixa(o.uid, caixa.situacao, caixa.recebimento);   // já decidido lá: vale o de lá
    this.orcamentos.anotarCaixa(o.uid, { enviado: true }, caixa.situacao);
  }

  // tudo o que o caixa vê. falha: por que a fila da loja não veio (os deste computador ainda aparecem)
  async listar() {
    let falha = "";
    try { await this.sincronizar(); } catch (erro) { falha = erro.message; }
    const linhas = new Map();
    const locais = this.orcamentos.listar().filter((o) => o.caixa);
    // feito agora e ainda a caminho da fila da loja: já aparece aqui
    for (const o of locais) {
      if (!this.dividida() || !o.caixa.enviado || (falha && o.caixa.situacao !== "esperando")) linhas.set(o.uid, { uid: o.uid, orcamento: o, ...o.caixa, entrega: entregaDe(o) });
    }
    if (!falha) {
      for (const l of this.fila.lista) if (!linhas.has(l.uid)) linhas.set(l.uid, { uid: l.uid, orcamento: l.dados, situacao: l.situacao, recebimento: l.recebimento, separacao: l.separacao, entrega: l.entrega || null });
      for (const p of this.fila.pedidos) linhas.set(p.uid, { uid: p.uid, orcamento: montarDoRobo(p), situacao: "esperando", recebimento: null, separacao: null });
    }
    return { falha, computador: this.computador, linhas: [...linhas.values()].map((l) => ({ ...l, correcao: correcaoDo(l.orcamento, l.separacao) })) };
  }

  // Vendas > Meus orçamentos: os que a pessoa fez, em qualquer computador. todos: a chefia vê os de todo mundo.
  async meus(quem, todos = false) {
    const { falha, linhas } = await this.listar();
    return { falha, linhas: linhas.filter((l) => l.orcamento.atendente && l.orcamento.origem !== "whatsapp" && (todos || l.orcamento.atendente.codigo === quem.codigo)).sort((a, b) => b.orcamento.criado_em.localeCompare(a.orcamento.criado_em)) };
  }

  // Troca os itens e dados de um orçamento ainda não pago. versao: a que a pessoa abriu para mudar.
  // Se o galpão já imprimiu, continua com ele: lá aparece o que tirar e o que pôr, e só segue depois de conferir.
  async corrigir(uid, pedido, catalogo, autorizacao, quem, todos = false) {
    const linha = await this.buscar(uid);
    const antes = linha.orcamento;
    if (!antes.atendente || antes.origem === "whatsapp" || (!todos && antes.atendente.codigo !== quem.codigo)) throw new Error("Só quem fez este orçamento pode mudar.");
    if (linha.situacao === "recebido") throw new Error("Este orçamento já foi pago e não dá mais para mudar.");
    if (linha.situacao !== "esperando") throw new Error(JA_FOI);
    if (antes.situacao === "saiu" || antes.situacao === "entregue") throw new Error("Esta entrega já saiu e não dá mais para mudar.");
    if (versaoDe(antes) !== pedido.versao) throw new Error(MUDOU);
    const novo = this.orcamentos.corrigir(antes, pedido, catalogo, autorizacao, { nome: quem.nome, codigo: quem.codigo });
    const noGalpao = Boolean(linha.separacao);
    if (noGalpao) novo.galpao = true;
    const local = this.orcamentos.listar().find((o) => o.uid === uid);
    if (this.dividida() && !(local && !local.caixa.enviado) && !(await this.robo.corrigirNoCaixa(uid, { ...novo, computador: antes.computador || this.computador }, versaoDe(antes)))) throw new Error(JA_FOI);
    if (local) this.orcamentos.trocarVersao(uid, novo);
    return { orcamento: novo, noGalpao };
  }

  // O relatório de um dia, das 00:00 às 23:59, com a loja toda. Quem monta e guarda é o computador do chatbot (ou o servidor).
  // Sem ele, sai só com os pedidos deste computador, e "falha" diz por quê.
  async relatorio(dia) {
    let falha = "";
    if (this.dividida()) {
      try {
        await this.sincronizar();
        return await this.robo.relatorioDoDia(dia);
      } catch (erro) { falha = erro.message; }
    }
    const linhas = this.orcamentos.listar().filter((o) => o.caixa)
      .map((o) => ({ uid: o.uid, orcamento: { ...o, computador: this.computador }, situacao: o.caixa.situacao, recebimento: o.caixa.recebimento, separacao: o.caixa.separacao, entrega: entregaDe(o) }))
      .sort((a, b) => Date.parse(a.orcamento.criado_em) - Date.parse(b.orcamento.criado_em));
    return relatorioDoDia(dia, { falha, daLoja: this.dividida(), linhas });
  }

  async buscar(uid) {
    const linha = (await this.listar()).linhas.find((l) => l.uid === uid);
    if (!linha) throw new Error("Este orçamento não está mais na fila do caixa.");
    return linha;
  }

  // Um pedido de qualquer dia, para a nota em PDF.
  async um(uid) {
    const naFila = (await this.listar()).linhas.find((l) => l.uid === uid);
    if (naFila) return naFila;
    const daLoja = this.dividida() ? await this.robo.pedidoDaLoja(uid) : null;
    if (daLoja) return daLoja;
    const o = this.orcamentos.listar().find((x) => x.uid === uid && x.caixa);
    if (!o) throw new Error("Não achei este pedido.");
    return { uid, orcamento: o, ...o.caixa, entrega: entregaDe(o) };
  }

  // versao: a que está na tela de quem recebe. Se o vendedor corrigiu nesse meio-tempo, o valor é outro.
  async receber(uid, { pagamento, recebidoCentavos, versao }, quem) {
    if (!PAGAMENTOS[pagamento]) throw new Error("Escolha a forma de pagamento.");
    const { orcamento } = await this.buscar(uid);
    if (versao && versao !== versaoDe(orcamento)) throw new Error(MUDOU);
    const recebimento = { pagamento, total_centavos: orcamento.total_centavos };
    if (pagamento === "dinheiro" && recebidoCentavos) {
      if (!Number.isInteger(recebidoCentavos) || recebidoCentavos < orcamento.total_centavos) throw new Error("O valor recebido é menor que o total.");
      recebimento.recebido_centavos = recebidoCentavos;
      recebimento.troco_centavos = recebidoCentavos - orcamento.total_centavos;
    }
    return this.decidir(uid, "recebido", recebimento, quem);
  }

  tirar(uid, quem) { return this.decidir(uid, "cancelado", {}, quem); }

  async decidir(uid, situacao, dados, quem) {
    const linha = await this.buscar(uid);
    if (linha.situacao !== "esperando") throw new Error(JA_FOI);
    const recebimento = { ...dados, quem: { nome: quem.nome, codigo: quem.codigo }, em: new Date().toISOString(), computador: this.computador };
    const local = this.orcamentos.listar().find((o) => o.uid === uid);
    const naLoja = this.dividida() && !(local && !local.caixa.enviado);
    if (naLoja) {
      if (this.fila.pedidos.some((p) => p.uid === uid)) await this.robo.mandarParaCaixa(uid, linha.orcamento, true);
      if (!(await this.robo.decidirNoCaixa(uid, situacao, recebimento, versaoDe(linha.orcamento)))) throw new Error(JA_FOI);
    }
    // sem a fila da loja (ou ela fora do ar e o orçamento só existe aqui): vale o deste computador, e a loja fica sabendo depois
    if (local && !this.orcamentos.anotarCaixa(uid, { situacao, recebimento, enviado: naLoja }, "esperando") && !naLoja) throw new Error(JA_FOI);
    return { ...linha, situacao, recebimento };
  }

  // estado: "separando" (imprimiu e está juntando), "pronto", "devolvido" (cancelado: guardou os produtos de volta) ou null (volta para a lista).
  // A separação guarda a versão e os itens que a pessoa viu. Se o orçamento mudar depois, só segue depois de conferir de novo (conferiu): imprimiu a correção ou viu na tela.
  // Quem pegou fica responsável; outra pessoa só mexe se assumir.
  async separar(uid, estado, quem, { versao = null, conferiu = false, assumir = false } = {}) {
    const linha = await this.buscar(uid);
    const o = linha.orcamento;
    const separacao = estado ? { estado, quem: { nome: quem.nome, codigo: quem.codigo }, em: new Date().toISOString(), versao: versaoDe(o), itens: resumoDosItens(o.itens) } : null;
    if (separacao) {
      // quem separou, quem assumiu no lugar e quem liberou: tudo fica para o relatório do dono
      const s = linha.separacao;
      const passos = s ? s.historico || [{ estado: s.estado, quem: s.quem, em: s.em }] : [];
      const ultimo = passos.at(-1);
      const repetiu = ultimo && ultimo.estado === estado && ultimo.quem && ultimo.quem.codigo === quem.codigo;
      separacao.historico = repetiu ? passos : [...passos, { estado, quem: separacao.quem, em: separacao.em }].slice(-20);
    }
    if ((linha.situacao === "cancelado") !== (estado === "devolvido")) throw new Error(linha.situacao === "cancelado" ? "Este pedido foi cancelado." : "Este pedido não foi cancelado.");
    if (estado !== "devolvido") {
      if (versao && versao !== versaoDe(o)) throw new Error("Este pedido foi corrigido agora. Confira de novo.");
      if (linha.correcao && !conferiu) throw new Error("Este pedido foi corrigido. Confira o que mudou antes de continuar.");
    }
    const local = this.orcamentos.listar().find((x) => x.uid === uid);
    for (const s of [linha.separacao, local && local.caixa.separacao]) {
      if (s && s.estado === "separando" && s.quem && s.quem.codigo !== quem.codigo && !assumir && estado !== "devolvido") throw new Error(`${s.quem.nome} já está separando este pedido. Para continuar no lugar, assuma.`);
    }
    if (this.dividida() && !(local && !local.caixa.enviado)) {
      if (this.fila.pedidos.some((p) => p.uid === uid)) await this.robo.mandarParaCaixa(uid, linha.orcamento, true);
      if (!(await this.robo.separarNoGalpao(uid, separacao, versaoDe(o), assumir || estado === "devolvido" ? undefined : quem.codigo))) throw new Error("Outra pessoa pegou ou mudou este pedido agora. Confira de novo.");
    }
    if (local) this.orcamentos.anotarCaixa(uid, { separacao });
    return separacao;
  }

  // o orçamento foi cancelado ou apagado neste computador: sai da fila também
  async desistir(ids, motivo, quem = null) {
    const alvo = new Set(ids);
    for (const o of this.orcamentos.listar()) {
      if (alvo.has(o.id) && o.caixa && o.caixa.situacao === "esperando") this.orcamentos.anotarCaixa(o.uid, { situacao: "cancelado", recebimento: { motivo, quem, em: new Date().toISOString() }, enviado: false }, "esperando");
    }
    if (this.andando) await this.andando.catch(() => {});      // a que já estava no meio não levou esta mudança
    await this.sincronizar();
  }
}

module.exports = { Caixa };
