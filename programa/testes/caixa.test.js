// Testes da aba Caixa: fila dividida entre computadores, sem receber duas vezes.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Orcamentos } = require("../orcamentos.js");
const { LivroCaixa, relatorioDoDia } = require("../fechamento.js");
const { RoboWhatsapp } = require("../robo.js");
const { Caixa } = require("../caixa.js");
const { criarServidor } = require("../chatbot/src/servidor.js");
const { cuponsDo, cupomDaSeparacao, cupomDoFechamento, cupomDoDia, cupomDaAbertura, notinhaDosItens } = require("../cupom.js");
const { criarRobo } = require("../chatbot/src/robo.js");

const CATALOGO = { produtos: [{ codigo: "0001", nome: "Coca-Cola 2L", categoria: "Refrigerante", ativo: true, embalagem: { tipo: "Fardo", quantidade: 9 }, precos: { unidade: 12, embalagem: 90, embalagem_comercio: 82, unidade_comercio: 9.11 } }] };
const ANA = { nome: "Ana", codigo: "002", cargo: "Vendedor" };
const BIA = { nome: "Bia", codigo: "003", cargo: "Caixa" };
const ITENS = [{ codigo: "0001", modalidade: "EMBALAGEM_NORMAL", quantidade: 2 }];
const pasta = () => fs.mkdtempSync(path.join(os.tmpdir(), "alenc-caixa-"));

function computador(nome, ligacao) {
  const orcamentos = new Orcamentos(path.join(pasta(), "orcamentos.json"));
  const robo = new RoboWhatsapp({ obter: () => ligacao.atual });
  return { orcamentos, caixa: new Caixa({ orcamentos, robo, dividida: () => ligacao.usa, computador: nome }), vender: (extra = {}) => orcamentos.criar({ itens: ITENS, ...extra }, CATALOGO, null, ANA) };
}

test("sem chatbot: a fila é deste computador, com troco e uma vez só", async () => {
  const c = computador("BALCAO", { usa: false });
  const o = c.vender({ cliente: "José" });
  assert.deepEqual((await c.caixa.listar()).linhas.map((l) => [l.uid, l.situacao]), [[o.uid, "esperando"]]);
  await assert.rejects(c.caixa.receber(o.uid, { pagamento: "cheque" }, BIA), /forma de pagamento/);
  await assert.rejects(c.caixa.receber(o.uid, { pagamento: "dinheiro", recebidoCentavos: 10000 }, BIA), /menor que o total/);
  const { recebimento } = await c.caixa.receber(o.uid, { pagamento: "dinheiro", recebidoCentavos: 20000 }, BIA);
  assert.deepEqual([recebimento.troco_centavos, recebimento.quem.nome], [2000, "Bia"]);
  await assert.rejects(c.caixa.receber(o.uid, { pagamento: "pix" }, BIA), /já foi recebido/);
  const nota = JSON.stringify(cuponsDo(c.orcamentos.buscar(o.id), { nomeLoja: "Loja", pix: "PIXCOPIAECOLA" }));
  assert.match(nota, /PAGO: DINHEIRO/);
  assert.doesNotMatch(nota, /PIXCOPIAECOLA/);
});

test("vários computadores: vendedor e chatbot caem no mesmo caixa; a rede pode falhar", async (t) => {
  const robo = criarRobo({ nomeLoja: "cervejao-alencar", pastaDados: pasta(), transcritor: { pronto: () => true, transcrever: async () => "" } });
  const servidor = criarServidor(robo);         // sem robo.iniciar(): não busca o catálogo na internet
  await new Promise((ok) => { servidor.listen(0, "127.0.0.1", ok); });
  t.after(async () => { servidor.closeAllConnections(); servidor.close(); await robo.parar(); });
  const certa = { endereco: `http://127.0.0.1:${servidor.address().port}`, chave: robo.acesso.chavePrograma() };
  const doVendedor = { usa: true, atual: null };
  const vendedor = computador("BALCAO", doVendedor);
  const caixa1 = computador("CAIXA1", { usa: true, atual: certa });
  const caixa2 = computador("CAIXA2", { usa: true, atual: certa });

  // sem rede: fica guardado e vai quando ela voltar
  const o = vendedor.vender({ cliente: "José" });
  await assert.rejects(vendedor.caixa.sincronizar());
  assert.equal((await caixa1.caixa.listar()).linhas.length, 0);
  doVendedor.atual = certa;
  await vendedor.caixa.sincronizar();
  const pedido = robo.banco.criarPedido({ conversaId: "c1", cliente: "Maria", telefone: "5561999990000", subtotal: 9000, taxa: 500, entrega: { tipo: "entrega", endereco: "Rua 1, 2", pagamento: "pix" },
    itens: [{ codigo: "0001", nome: "Coca-Cola 2L", modalidade: "EMBALAGEM_NORMAL", descricao: "Fardo c/ 9", quantidade: 1, preco_centavos: 9000, subtotal_centavos: 9000 }] });
  assert.equal((await caixa1.caixa.listar()).linhas.length, 1);          // ainda sem aprovação da loja: não aparece
  robo.banco.decidirPedido(pedido.id, "aprovado", "Beto", 500);
  const { linhas } = await caixa1.caixa.listar();
  assert.deepEqual(linhas.map((l) => [l.orcamento.cliente, l.orcamento.total_centavos, l.orcamento.computador]), [["José", 18000, "BALCAO"], ["Maria", 9500, undefined]]);

  // o galpão separa o do chatbot, e o caixa fica sabendo
  const maria = linhas[1].uid;
  const galpao = computador("GALPAO", { usa: true, atual: certa });
  await galpao.caixa.separar(maria, "separando", BIA);
  await galpao.caixa.separar(maria, "pronto", BIA);
  assert.equal((await caixa1.caixa.buscar(maria)).separacao.estado, "pronto");

  // dois caixas ao mesmo tempo: só um recebe
  for (const uid of [o.uid, maria]) {
    const r = await Promise.allSettled([caixa1.caixa.receber(uid, { pagamento: "pix" }, BIA), caixa2.caixa.receber(uid, { pagamento: "cartao" }, BIA)]);
    assert.deepEqual(r.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
  }
  await vendedor.caixa.sincronizar();
  assert.equal(vendedor.orcamentos.buscar(o.id).caixa.situacao, "recebido");
  // emitido depois no Televendas: é o mesmo pedido, já pago
  const emitido = vendedor.vender({ tipo: "televenda", roboUid: maria, entrega: { cliente: "Maria", endereco: "Rua 1", pagamento: "pix" } });
  await vendedor.caixa.sincronizar();
  assert.equal(vendedor.orcamentos.buscar(emitido.id).caixa.situacao, "recebido");
  assert.equal((await caixa1.caixa.listar()).linhas.filter((l) => l.situacao === "esperando").length, 0);

  // apagado ou cancelado pelo vendedor: sai do caixa
  const p = vendedor.vender();
  await vendedor.caixa.sincronizar();
  await vendedor.caixa.desistir([p.id], "x");
  await assert.rejects(caixa1.caixa.receber(p.uid, { pagamento: "pix" }, BIA), /já foi recebido ou saiu/);

  // rede caiu: não recebe o que é de todos, para não receber duas vezes
  const q = vendedor.vender();
  await vendedor.caixa.sincronizar();
  doVendedor.atual = null;
  assert.match((await vendedor.caixa.listar()).falha, /robô/);
  await assert.rejects(vendedor.caixa.receber(q.uid, { pagamento: "pix" }, BIA), /não está mais na fila/);
});

test("galpão: só o que foi mandado para lá; o papel não tem preço por item", async () => {
  const c = computador("BALCAO", { usa: false });
  assert.equal(c.vender().galpao, false);
  assert.equal(c.vender({ tipo: "televenda", entrega: { cliente: "M", endereco: "Rua 1", pagamento: "pix" } }).galpao, true);
  const o = c.vender({ galpao: true, cliente: "José" });
  await c.caixa.separar(o.uid, "separando", BIA);
  assert.equal((await c.caixa.buscar(o.uid)).separacao.quem.nome, "Bia");
  await c.caixa.separar(o.uid, null, BIA);
  assert.equal((await c.caixa.buscar(o.uid)).separacao, null);
  const papel = JSON.stringify(cupomDaSeparacao(o, { nomeLoja: "Loja" }));
  assert.match(papel, /LEVAR AO CAIXA[\s\S]*2 x Fardo c\/ 9[\s\S]*Coca-Cola 2L[\s\S]*180,00/);
  assert.doesNotMatch(papel, /90,00/);
  assert.match(JSON.stringify(notinhaDosItens(o, { nomeLoja: "Loja" })), /ITENS DO PEDIDO[\s\S]*2 x Fardo c\/ 9[\s\S]*Coca-Cola 2L/);
  c.orcamentos.anotarCaixa(o.uid, { situacao: "cancelado" });
  await assert.rejects(c.caixa.separar(o.uid, "pronto", BIA), /cancelado/);
});

test("caixa do dia: abertura, sangria, suprimento e saída entram na conta da gaveta; recomeça fechado", async () => {
  const c = computador("CAIXA", { usa: false });
  const dir = pasta();
  const livro = new LivroCaixa(dir, "CAIXA");
  const receber = async (o, dados) => { livro.exigirAberto(); const p = await c.caixa.receber(o.uid, dados, BIA); livro.anotar(p); livro.anotar(p); };
  assert.throws(() => livro.exigirAberto(), /Abra o caixa/);
  assert.throws(() => livro.fechar({ contadoCentavos: 0, quem: "Bia" }), /Abra o caixa/);
  assert.throws(() => livro.movimentar({ tipo: "sangria", centavos: 100, quem: "Bia" }), /Abra o caixa/);
  for (const centavos of [undefined, -1, 1.5]) assert.throws(() => livro.abrir({ centavos, quem: "Bia" }), /valor/);
  livro.abrir({ centavos: 5000, quem: "Bia" });
  assert.throws(() => livro.abrir({ centavos: 0, quem: "Bia" }), /já está aberto/);
  await receber(c.vender(), { pagamento: "dinheiro", recebidoCentavos: 20000 });
  await receber(c.vender(), { pagamento: "pix" });
  await receber(c.orcamentos.criar({ itens: ITENS }, CATALOGO, null, { nome: "Caixa", codigo: "CAIXA" }), { pagamento: "cartao" });
  livro.movimentar({ tipo: "sangria", centavos: 10000, quem: "Bia" });
  livro.movimentar({ tipo: "suprimento", centavos: 2000, motivo: "Troco", quem: "Bia" });
  assert.throws(() => livro.movimentar({ tipo: "saida", centavos: 1500, quem: "Bia" }), /gasto/);
  assert.throws(() => livro.movimentar({ tipo: "constructor", centavos: 1500, quem: "Bia" }), /inválido/);
  assert.throws(() => livro.movimentar({ tipo: "sangria", centavos: 0, quem: "Bia" }), /valor/);
  livro.movimentar({ tipo: "saida", centavos: 1500, motivo: "Gelo", quem: "Bia" });
  assert.throws(() => livro.fechar({ quem: "Bia" }), /valor/);
  assert.equal(livro.fechar({ contadoCentavos: 12500, quem: "Bia" }), undefined);      // quem fecha não recebe a conta
  const [f] = livro.listar();
  assert.deepEqual([f.esperado_centavos, f.diferenca_centavos, f.resumo.vendas, f.resumo.total_centavos], [5000 + 18000 + 2000 - 10000 - 1500, -1000, 3, 54000]);
  assert.deepEqual(f.resumo.vendedores.map((v) => [v.nome, v.vendas]), [["Ana", 2], ["Venda direta", 1]]);
  assert.deepEqual(f.resumo.origens.map((x) => [x.nome, x.vendas]), [["Orçamento", 2], ["Venda direta", 1]]);
  assert.deepEqual(f.resumo.produtos.map((p) => [p.nome, p.quantidade]), [["Coca-Cola 2L", 6]]);
  assert.match(JSON.stringify(cupomDoFechamento(f, { nomeLoja: "Loja" })), /TOTAL R\$.540,00[\s\S]*Abertura +R\$.50,00[\s\S]*FALTOU +R\$.10,00[\s\S]*Saída[\s\S]*Gelo/);
  assert.deepEqual([livro.ler().numero, livro.ler().abertura, livro.ler().recebimentos.length], [2, null, 0]);
  // desligou entre gravar o fechamento e esvaziar o caixa: não conta de novo
  fs.writeFileSync(path.join(dir, "aberto.json"), JSON.stringify({ numero: 1, abertura: f.abertura, movimentos: f.movimentos, recebimentos: f.recebimentos }));
  assert.deepEqual([livro.ler().numero, livro.ler().abertura], [2, null]);
  // no dia seguinte o relatório sabe quanto ficou na gaveta, e dia sem venda também fecha
  livro.abrir({ centavos: 12000, quem: "Bia" });
  livro.fechar({ contadoCentavos: 12000, quem: "Bia" });
  assert.deepEqual([livro.listar()[0].anterior_centavos, livro.listar()[0].diferenca_centavos], [12500, 0]);
});

test("fechamentos de todos os caixas chegam ao computador do chatbot, uma vez cada", async (t) => {
  const robo = criarRobo({ nomeLoja: "cervejao-alencar", pastaDados: pasta(), transcritor: { pronto: () => true, transcrever: async () => "" } });
  const servidor = criarServidor(robo);
  await new Promise((ok) => { servidor.listen(0, "127.0.0.1", ok); });
  t.after(async () => { servidor.closeAllConnections(); servidor.close(); await robo.parar(); });
  const ligacao = new RoboWhatsapp({ obter: () => ({ endereco: `http://127.0.0.1:${servidor.address().port}`, chave: robo.acesso.chavePrograma() }) });
  for (const nome of ["CAIXA1", "CAIXA2"]) {
    const dir = pasta();
    const livro = new LivroCaixa(dir, nome);
    livro.abrir({ centavos: 100, quem: "Bia" });
    livro.fechar({ contadoCentavos: 100, quem: "Bia" });
    await livro.enviar(ligacao);
    await new LivroCaixa(dir, nome).enviar(ligacao);        // reabriu o programa: manda de novo e não duplica
  }
  const lista = await ligacao.fechamentos();
  assert.deepEqual(lista.map((f) => f.computador).sort(), ["CAIXA1", "CAIXA2"]);
  assert.equal((await ligacao.fechamento(lista[0].uid)).contado_centavos, 100);
});

test("pedidos do dia: junta todos os computadores e o chatbot, mesmo depois de apagar o histórico", async (t) => {
  const robo = criarRobo({ nomeLoja: "cervejao-alencar", pastaDados: pasta(), transcritor: { pronto: () => true, transcrever: async () => "" } });
  const servidor = criarServidor(robo);
  await new Promise((ok) => { servidor.listen(0, "127.0.0.1", ok); });
  t.after(async () => { servidor.closeAllConnections(); servidor.close(); await robo.parar(); });
  const certa = { endereco: `http://127.0.0.1:${servidor.address().port}`, chave: robo.acesso.chavePrograma() };
  const ligacao = { usa: true, atual: certa };
  const [a, b, dono] = [computador("BALCAO", ligacao), computador("CAIXA", { usa: true, atual: certa }), computador("ESCRITORIO", { usa: true, atual: certa })];
  const o = a.vender({ cliente: "José" });
  const desistiu = a.vender();
  b.vender();
  for (const c of [a, b]) await c.caixa.sincronizar();
  await b.caixa.receber(o.uid, { pagamento: "pix" }, BIA);
  await b.caixa.tirar(desistiu.uid, BIA);
  const p = robo.banco.criarPedido({ conversaId: "c1", cliente: "Maria", telefone: "", subtotal: 9000, taxa: 500, entrega: { tipo: "retirada", pagamento: "pix" }, itens: [{ codigo: "0001", nome: "Coca-Cola 2L", modalidade: "EMBALAGEM_NORMAL", descricao: "Fardo c/ 9", quantidade: 1, preco_centavos: 9000, subtotal_centavos: 9000 }] });
  robo.banco.decidirPedido(p.id, "aprovado", "Dono", 500);
  a.orcamentos.apagar("todos");
  const agora = Date.now();
  const r = relatorioDoDia("2026-12-25", await dono.caixa.periodo(agora - 60000, agora + 60000));
  assert.deepEqual(r.pedidos.map((x) => [x.origem, x.situacao, x.computador]), [["Orçamento", "recebido", "BALCAO"], ["Orçamento", "cancelado", "BALCAO"], ["Orçamento", "esperando", "CAIXA"], ["WhatsApp", "esperando", ""]]);
  assert.deepEqual([r.falha, r.resumo.total_centavos, r.cancelado.pedidos, r.esperando.total_centavos], ["", 18000, 1, 18000 + 9500]);
  assert.match(JSON.stringify(cupomDoDia(r, { nomeLoja: "Loja" })), /PEDIDOS DO DIA 25\/12\/2026[\s\S]*Orçamento [A-Z0-9]{5} José[\s\S]*CANCELADO/);
  assert.equal((await dono.caixa.periodo(agora + 60000, agora + 120000)).linhas.length, 0);
  ligacao.atual = { ...certa, endereco: "http://127.0.0.1:9" };
  assert.match((await a.caixa.periodo(agora - 60000, agora + 60000)).falha, /Não consegui falar/);
});

test("trocar usuário do caixa: motivo, tempo de intervalo e quem recebeu em cada período", () => {
  const livro = new LivroCaixa(pasta(), "CAIXA");
  const as = (hora) => new Date(`2026-12-25T${hora}:00.000Z`);
  const receber = (hora, centavos) => livro.anotar({ uid: `venda-${hora}`, orcamento: { id: 1, atendente: ANA, itens: [] }, recebimento: { em: as(hora).toISOString(), pagamento: "pix", total_centavos: centavos } });
  assert.throws(() => livro.trocar({ para: ANA, motivo: "Intervalo" }), /Abra o caixa/);
  livro.abrir({ centavos: 0, quem: "Bia", operador: { nome: "Bia", codigo: "003" } }, as("08:00"));
  receber("09:00", 1000);
  assert.throws(() => livro.exigirOperador(ANA), /Bia está no caixa/);
  assert.throws(() => livro.trocar({ para: BIA, motivo: "Intervalo" }), /já está/);
  assert.throws(() => livro.trocar({ para: ANA, motivo: " " }), /motivo/);
  livro.trocar({ para: ANA, motivo: "Intervalo" }, as("12:00"));
  livro.exigirOperador(ANA);
  assert.throws(() => livro.exigirOperador(BIA), /Ana está no caixa/);
  assert.deepEqual(livro.situacao().ausentes.map((a) => [a.quem.nome, a.motivo]), [["Bia", "Intervalo"]]);
  receber("12:10", 500);
  livro.trocar({ para: BIA }, as("12:32"));                       // voltou: não precisa de motivo
  assert.deepEqual([livro.situacao().operador.nome, livro.situacao().ausentes.length], ["Bia", 0]);
  receber("13:00", 2000);
  livro.trocar({ para: ANA, motivo: "Fim do turno" }, as("17:00"));
  livro.trocar({ para: { nome: "Leo", codigo: "005" }, motivo: "Banco" }, as("17:30"));
  livro.fechar({ contadoCentavos: 0, quem: "Leo" }, as("18:35"));
  const [f] = livro.listar();
  assert.deepEqual(f.turnos.map((x) => [x.quem.nome, x.minutos, x.total_centavos]), [["Bia", 240, 1000], ["Ana", 32, 500], ["Bia", 268, 2000], ["Ana", 30, 0], ["Leo", 65, 0]]);
  assert.deepEqual(f.ausencias.map((x) => [x.quem.nome, x.motivo, x.minutos, x.substituto.nome]), [["Bia", "Intervalo", 32, "Ana"], ["Ana", "Banco", null, "Leo"]]);
  assert.match(JSON.stringify(cupomDoFechamento(f, { nomeLoja: "Loja" })), /QUEM FICOU NO CAIXA[\s\S]*4h00[\s\S]*INTERVALOS E AUSÊNCIAS[\s\S]*Bia - Intervalo +32 min[\s\S]*Ana - Banco +não voltou/);
  assert.deepEqual(livro.situacao().trocas, []);
});

test("corrigir: código próprio, só quem fez, não depois de pago, e o preço vem do catálogo", async () => {
  const c = computador("BALCAO", { usa: false });
  const o = c.vender({ cliente: "José" });
  assert.match(o.codigo, /^[A-Z][A-Z2-9]{4}$/);
  assert.deepEqual([o.versao, (await c.caixa.meus(ANA)).linhas.length, (await c.caixa.meus(BIA)).linhas.length, (await c.caixa.meus(BIA, true)).linhas.length], [1, 1, 0, 1]);
  const pedido = { versao: 1, cliente: "José", itens: [{ codigo: "0001", modalidade: "UNIDADE_NORMAL", quantidade: 5 }] };
  await assert.rejects(c.caixa.corrigir(o.uid, pedido, CATALOGO, null, BIA), /Só quem fez/);
  const { orcamento, noGalpao } = await c.caixa.corrigir(o.uid, pedido, CATALOGO, null, ANA);
  assert.deepEqual([orcamento.id, orcamento.codigo, orcamento.versao, orcamento.total_centavos, orcamento.versoes[0].total_centavos, noGalpao], [o.id, o.codigo, 2, 6000, 18000, false]);
  assert.match(JSON.stringify(cuponsDo(orcamento, { nomeLoja: "Loja", pix: null })), new RegExp(`Código ${o.codigo}[\\s\\S]*CORRIGIDO \\(versão 2\\)`));
  await assert.rejects(c.caixa.corrigir(o.uid, pedido, CATALOGO, null, ANA), /corrigido agora/);        // abriu a versão velha
  await assert.rejects(c.caixa.receber(o.uid, { pagamento: "pix", versao: 1 }, BIA), /corrigido agora/);
  assert.equal((await c.caixa.receber(o.uid, { pagamento: "pix", versao: 2 }, BIA)).recebimento.total_centavos, 6000);
  await assert.rejects(c.caixa.corrigir(o.uid, { ...pedido, versao: 2 }, CATALOGO, null, ANA), /já foi pago/);
});

test("corrigir: o desconto do patrão continua, mas não passa da porcentagem liberada", async () => {
  const c = computador("BALCAO", { usa: false });
  const patrao = { nome: "Dono", codigo: "001", cargo: "Proprietário", descontoMaximo: 100 };
  const o = c.orcamentos.criar({ itens: ITENS, desconto: { tipo: "valor", valor: 18 } }, CATALOGO, patrao, ANA);
  const corrigir = (quantidade, versao) => c.caixa.corrigir(o.uid, { versao, itens: [{ ...ITENS[0], quantidade }], desconto: { manter: true } }, CATALOGO, null, ANA);
  await assert.rejects(corrigir(1, 1), /no máximo/);
  const { orcamento } = await corrigir(4, 1);
  assert.deepEqual([orcamento.desconto.centavos, orcamento.desconto.autorizado_por], [1800, "Dono (cód. 001)"]);
});

test("galpão imprimiu e o vendedor corrigiu: mostra o que tirar e pôr, e só segue com o papel novo", async () => {
  const c = computador("BALCAO", { usa: false });
  const o = c.vender({ galpao: true });
  const linha = () => c.caixa.buscar(o.uid);
  const corrigir = (versao, itens, galpao = false) => c.caixa.corrigir(o.uid, { versao, galpao, itens }, CATALOGO, null, ANA);
  await corrigir(1, [{ ...ITENS[0], quantidade: 3 }], true);                                   // ninguém imprimiu: só troca
  assert.equal((await linha()).correcao, null);
  await assert.rejects(c.caixa.separar(o.uid, "separando", BIA, { versao: 1, imprimiu: true }), /corrigido agora/);
  await c.caixa.separar(o.uid, "separando", BIA, { versao: 2, imprimiu: true });
  const { orcamento, noGalpao } = await corrigir(2, [{ ...ITENS[0], quantidade: 1 }, { codigo: "0001", modalidade: "UNIDADE_NORMAL", quantidade: 4 }]);
  assert.deepEqual([noGalpao, orcamento.galpao], [true, true]);                                  // mandou para o caixa, mas o galpão precisa saber
  const { correcao } = await linha();
  assert.deepEqual([correcao.de, correcao.para, correcao.tirar.map((i) => [i.quantidade, i.modalidade]), correcao.colocar.map((i) => [i.quantidade, i.modalidade])], [2, 3, [[2, "EMBALAGEM_NORMAL"]], [[4, "UNIDADE_NORMAL"]]]);
  await assert.rejects(c.caixa.separar(o.uid, "pronto", BIA), /Imprima a correção/);
  assert.match(JSON.stringify(cupomDaSeparacao(orcamento, { nomeLoja: "Loja", correcao })), /PEDIDO CORRIGIDO[\s\S]*TIRAR: 2 x Fardo[\s\S]*PÔR: 4 x Unidade[\s\S]*COMO FICA/);
  await c.caixa.separar(o.uid, "separando", BIA, { versao: 3, imprimiu: true });
  await c.caixa.separar(o.uid, "pronto", BIA);
  assert.equal((await linha()).correcao, null);
  await assert.rejects(c.caixa.separar(o.uid, "devolvido", BIA), /não foi cancelado/);
  await c.caixa.tirar(o.uid, BIA);
  await c.caixa.separar(o.uid, "devolvido", BIA);                                                // cancelou depois de separar
  assert.equal((await linha()).separacao.estado, "devolvido");
});

test("corrigir em outro computador: vale para todos, e quem chegou tarde não passa por cima", async (t) => {
  const raiz = pasta();
  const servidorRobo = criarRobo({ nomeLoja: "cervejao-alencar", pastaDados: raiz, transcritor: { pronto: () => true, transcrever: async () => "" } });
  const servidor = criarServidor(servidorRobo);
  await new Promise((ok) => { servidor.listen(0, "127.0.0.1", ok); });
  t.after(() => { servidor.close(); servidorRobo.banco.fechar(); });
  const ligacao = { usa: true, atual: { endereco: `http://127.0.0.1:${servidor.address().port}`, chave: servidorRobo.acesso.chavePrograma() } };
  const [balcao, outro] = [computador("BALCAO", ligacao), computador("OUTRO", ligacao)];
  const o = balcao.vender({ galpao: true });
  await balcao.caixa.sincronizar();
  await outro.caixa.separar(o.uid, "separando", BIA, { versao: 1, imprimiu: true });
  const pedido = (versao, quantidade) => ({ versao, itens: [{ ...ITENS[0], quantidade }] });
  await outro.caixa.corrigir(o.uid, pedido(1, 5), CATALOGO, null, ANA);
  const linha = await balcao.caixa.buscar(o.uid);
  assert.deepEqual([linha.orcamento.versao, linha.correcao.colocar[0].quantidade, balcao.orcamentos.buscar(o.id).total_centavos, balcao.orcamentos.listar().length, outro.orcamentos.listar().length], [2, 3, 45000, 1, 0]);
  assert.equal(await balcao.caixa.robo.corrigirNoCaixa(o.uid, linha.orcamento, 1), false);
  assert.equal(await balcao.caixa.robo.decidirNoCaixa(o.uid, "recebido", {}, 1), false);
  assert.equal(await balcao.caixa.robo.separarNoGalpao(o.uid, { estado: "pronto" }, 1), false);
  await outro.caixa.receber(o.uid, { pagamento: "pix", versao: 2 }, BIA);
  await assert.rejects(balcao.caixa.corrigir(o.uid, pedido(2, 1), CATALOGO, null, ANA), /já foi pago/);
});

test("abrir o caixa: a nota diz quem abriu, a função, quando e com quanto", () => {
  const livro = new LivroCaixa(pasta(), "CAIXA");
  livro.abrir({ centavos: 15000, quem: "Ana (cód. 002)", operador: { nome: "Ana", codigo: "002" }, cargo: "Vendedor" });
  assert.match(JSON.stringify(cupomDaAbertura({ abertura: livro.exigirAberto().abertura, computador: "CAIXA" }, { nomeLoja: "Loja" })), /ABERTURA DO CAIXA[\s\S]*\d\d\/\d\d\/\d{4}[\s\S]*\d\d:\d\d:\d\d[\s\S]*Ana[\s\S]*Vendedor[\s\S]*150,00/);
});
