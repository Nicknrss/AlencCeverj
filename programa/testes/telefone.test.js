// Testes do programa no telefone: só entra telefone liberado, cada um com a sua pessoa e o seu caixa.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { Orcamentos } = require("../orcamentos.js");
const { Caixa } = require("../caixa.js");
const { Seguranca } = require("../seguranca.js");
const { Telefone, LivrosDeTelefone } = require("../telefone.js");
const { CadastroDaLoja } = require("../funcionarios.js");

const CATALOGO = { produtos: [{ codigo: "0001", nome: "Coca-Cola 2L", categoria: "Refrigerante", ativo: true, embalagem: { tipo: "Fardo", quantidade: 9 }, precos: { unidade: 12, embalagem: 90, embalagem_comercio: 82, unidade_comercio: 9.11 } }] };
const ITENS = [{ codigo: "0001", modalidade: "EMBALAGEM_NORMAL", quantidade: 2 }];

async function loja(t) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "alenc-telefone-"));
  const seguranca = new Seguranca(path.join(pasta, "seguranca.json"));
  seguranca.criarProprietario({ codigo: "001", nome: "Dono", senha: "1234" });
  for (const [codigo, nome, cargo] of [["002", "Ana", "Vendedor"], ["003", "Bia", "Caixa"], ["004", "Zeca", "Galpão"], ["005", "Téo", "Galpão"]]) seguranca.salvarUsuario({ codigo, nome, cargo, descontoMaximo: 0, senha: "s123" });
  const orcamentos = new Orcamentos(path.join(pasta, "orcamentos.json"));
  const livros = new LivrosDeTelefone(path.join(pasta, "caixa"));
  const impressos = [];
  const robo = {};
  const prefs = { nomeLoja: "Loja", impressoraCupom: "", imprimirAoGerar: true };
  const telefone = new Telefone({
    arquivo: path.join(pasta, "telefones.json"), livros,
    partes: {
      cadastro: new CadastroDaLoja({ seguranca, robo, dividida: () => false }),
      robo, sincronizacao: { dados: CATALOGO, resumo: () => ({ versao: 1 }), conferir: async () => ({}) }, escrita: {}, orcamentos, enviarFechamentos: async () => {},
      caixa: new Caixa({ orcamentos, robo: {}, dividida: () => false, computador: "BALCAO" }), preferencias: { obter: () => prefs }, livros: { todos: () => livros.todos() },
      imprimir: { lista: async (l) => { impressos.push(l[0].nome); }, orcamento: async () => { impressos.push("nota"); } },
    },
    novaSeguranca: () => new Seguranca(path.join(pasta, "seguranca.json")), preferencias: () => prefs, salvarPreferencias: () => prefs, pdf: async () => "",
  });
  const servidor = http.createServer(async (req, res) => { if (!(await telefone.atender(req, res, new URL(req.url, "http://x")))) { res.writeHead(404); res.end(); } });
  await new Promise((ok) => { servidor.listen(0, "127.0.0.1", ok); });
  t.after(() => { servidor.closeAllConnections(); servidor.close(); });
  const base = `http://127.0.0.1:${servidor.address().port}/loja/`;
  const pedir = (cookie, canal, corpo, tipo = "application/json") => fetch(`${base}api/${canal}`, { method: "POST", headers: { "Content-Type": tipo, Cookie: cookie || "" }, body: JSON.stringify(corpo) });
  async function aparelho() {
    const r = await pedir("", "liberar", { convite: telefone.convite() });
    const cookie = r.headers.get("set-cookie").split(";")[0];
    const chamar = async (canal, ...argumentos) => { const x = await (await pedir(cookie, canal, { argumentos })).json(); if (x.erro) throw new Error(x.erro); return x.valor; };
    chamar.cookie = cookie;
    return chamar;
  }
  return { base, pedir, aparelho, telefone, seguranca, impressos, livros, robo, orcamentos };
}

const entrar = (a, tela, codigo) => a("acesso:entrar", tela, { codigo, senha: "s123" });

test("só telefone liberado conversa com o programa; trocar o QR Code desconecta todos", async (t) => {
  const { base, pedir, aparelho, telefone } = await loja(t);
  const pagina = await (await fetch(base)).text();
  assert.match(pagina, /ponte\.js[\s\S]*base\.js/);
  assert.match(pagina, /class="no-telefone"/);
  assert.doesNotMatch(pagina, /connect-src 'none'/);
  assert.match(await (await fetch(`${base}canais.js`)).text(), /"entrarNaTela":"acesso:entrar"/);
  for (const nome of ["../main.js", "..%2Fmain.js", "nada.js"]) assert.notEqual((await fetch(base + nome)).status, 200);
  assert.equal((await pedir("", "acesso:entrar", { argumentos: ["consulta", { codigo: "002", senha: "s123" }] })).status, 401);
  assert.equal((await pedir("", "liberar", { convite: "0".repeat(32) })).status, 403);
  const a = await aparelho();
  assert.equal((await pedir(a.cookie, "catalogo:estado", {}, "text/plain")).status, 415);
  assert.equal((await pedir(a.cookie, "github:definirToken", {})).status, 404);
  await assert.rejects(a("preferencias:salvar", { nomeLoja: "x" }));
  assert.equal(JSON.stringify(telefone.ler()).includes(a.cookie.split("=")[1]), false);      // só o hash fica guardado
  telefone.trocarConvite();
  assert.equal((await pedir(a.cookie, "catalogo:estado", {})).status, 401);
});

test("cada telefone tem a sua pessoa; recarregar não tira, e quem sai do cadastro perde o acesso", async (t) => {
  const { aparelho, telefone, seguranca } = await loja(t);
  const [a, b] = [await aparelho(), await aparelho()];
  await assert.rejects(entrar(a, "caixa", "004"), /não abre/);
  await entrar(a, "consulta", "002");
  await entrar(b, "galpao", "004");
  assert.equal((await a("acesso:inicio")).nome, "Ana");
  assert.equal((await b("acesso:inicio")).nome, "Zeca");
  assert.deepEqual(telefone.listar().map((x) => x.pessoa), ["Ana", "Zeca"]);
  await assert.rejects(b("orcamentos:meus"), /entre com o seu código/);
  const dono = seguranca.listar().find((u) => u.codigo === "002");
  seguranca.removerUsuario(dono.id);
  assert.equal(await a("acesso:inicio"), null);
});

test("do telefone do vendedor ao galpão e ao caixa: um responsável só, e nada impresso sem pedir", async (t) => {
  const { aparelho, impressos, livros } = await loja(t);
  const [ana, zeca, teo, bia] = await Promise.all([1, 2, 3, 4].map(() => aparelho()));
  await entrar(ana, "consulta", "002");
  await entrar(zeca, "galpao", "004");
  await entrar(teo, "galpao", "005");
  await entrar(bia, "caixa", "003");
  const o = await ana("orcamentos:criar", { atendente: "002", galpao: true, itens: ITENS });
  await zeca("galpao:separar", o.uid, "separando", 1);
  await assert.rejects(teo("galpao:separar", o.uid, "separando", 1), /Zeca já está separando/);
  await assert.rejects(teo("galpao:separar", o.uid, "pronto", 1), /Zeca já está separando/);
  assert.equal((await bia("caixa:listar")).linhas[0].separacao.quem.nome, "Zeca");
  await teo("galpao:separar", o.uid, "separando", 1, { assumir: true });
  await teo("galpao:separar", o.uid, "pronto", 1);
  assert.deepEqual(await bia("caixa:abrir", 5000), { falha: "", semNota: true });
  const pago = await bia("caixa:receber", o.uid, { pagamento: "pix", versao: 1 });
  assert.equal(pago.recebimento.quem.nome, "Bia");
  assert.equal(livros.todos().length, 1);
  assert.equal(livros.todos()[0].ler().recebimentos.length, 1);
  assert.equal(livros.todos()[0].computador, "Telefone de Bia");
  assert.deepEqual(impressos, []);
  // o telefone não imprime de jeito nenhum: no lugar, a nota em PDF, só de quem fez ou recebeu
  await assert.rejects(bia("caixa:imprimir", o.uid), /só dá para fazer no computador/);
  assert.deepEqual(impressos, []);
  for (const quem of [ana, bia]) {
    const nota = await quem("nota:pdf", o.uid);
    const bytes = Buffer.from(nota.base64, "base64");
    assert.match(nota.nome, /\.pdf$/);
    assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
    assert.ok(bytes.length < 20000);
  }
  await assert.rejects(zeca("nota:pdf", o.uid), /outra pessoa/);
  await assert.rejects(ana("relatorio:pdf", "2026-01-01"));
  await assert.rejects(ana("estoque:listar"));
  // e o dono vê quem fez cada parte
  const dono = await aparelho();
  await dono("acesso:dono", { codigo: "001", senha: "1234" });
  const d = new Date();
  const hoje = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  const dia = await dono("relatorio:dia", hoje);
  const nomes = dia.pedidos[0].responsaveis.map((r) => r.quem).join(" ");
  for (const nome of ["Ana", "Zeca", "Téo", "Bia"]) assert.ok(nomes.includes(nome), `${nome} em: ${nomes}`);
  assert.deepEqual(dia.equipe.map((p) => p.nome).sort(), ["Ana", "Bia", "Téo", "Zeca"]);
  assert.match((await dono("relatorio:pdf", hoje)).nome, /\.pdf$/);
});

test("a nota de outro dia só o dono abre", async (t) => {
  const { aparelho, orcamentos } = await loja(t);
  const [ana, dono] = [await aparelho(), await aparelho()];
  await entrar(ana, "consulta", "002");
  await dono("acesso:dono", { codigo: "001", senha: "1234" });
  const o = await ana("orcamentos:criar", { atendente: "002", itens: ITENS });
  await ana("nota:pdf", o.uid);
  orcamentos.gravar(orcamentos.listar().map((x) => ({ ...x, criado_em: new Date(Date.now() - 2 * 86400000).toISOString() })));
  await assert.rejects(ana("nota:pdf", o.uid), /outro dia/);
  assert.match((await dono("nota:pdf", o.uid)).nome, /\.pdf$/);
});

test("WhatsApp no telefone: entra com a pessoa certa e a entrada antiga cai quando ela sai", async (t) => {
  const { base, aparelho, robo } = await loja(t);
  const entradas = [];
  const saidas = [];
  Object.assign(robo, { entrarNoPainel: async (p) => { entradas.push(p); return { token: `ficha${entradas.length}`, duracao: 3600000 }; }, sairDoPainel: async (f) => { saidas.push(f); } });
  const a = await aparelho();
  const abrir = () => fetch(`${base}api/chatbot:entrar`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: a.cookie }, body: '{"argumentos":[]}' });
  assert.equal((await abrir()).status, 400);                      // ninguém entrou
  await entrar(a, "galpao", "004");
  assert.equal((await abrir()).status, 400);                      // o galpão não tem WhatsApp
  await entrar(a, "consulta", "002");
  const r = await abrir();
  assert.equal(r.status, 200);
  assert.match(r.headers.get("set-cookie"), /^sessao=ficha1; Path=\/; HttpOnly; SameSite=Strict/);
  assert.deepEqual(entradas, [{ codigo: "002", nome: "Ana", cargo: "Vendedor", cargos: ["Vendedor"] }]);
  await a("acesso:sair");
  assert.deepEqual(saidas, ["ficha1"]);
});
