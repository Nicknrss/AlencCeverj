// O GitHub como servidor da loja, com um GitHub de mentira (contents + sha, como o de verdade).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { Seguranca } = require("../seguranca.js");
const { CadastroDaLoja } = require("../funcionarios.js");
const { Nuvem } = require("../nuvem.js");

const pastaNova = () => fs.mkdtempSync(path.join(os.tmpdir(), "alenc-nuvem-"));

async function github(t) {
  const g = { arquivos: new Map(), privado: true, gravacoes: 0, fora: false };
  const servidor = http.createServer(async (req, res) => {
    const responder = (codigo, dados, cab = {}) => { res.writeHead(codigo, { "Content-Type": "application/json", ...cab }); res.end(codigo === 304 ? undefined : JSON.stringify(dados)); };
    let texto = "";
    for await (const parte of req) texto += parte;
    if (g.fora) return req.socket.destroy();
    if (req.headers.authorization !== "Bearer certo") return responder(404, {});
    const caminho = req.url.replace("/repos/dono/dados", "");
    if (caminho === "") return responder(200, { private: g.privado });
    if (caminho === "/git/blobs") return responder(201, {});
    const nome = caminho.replace("/contents/", "");
    const atual = g.arquivos.get(nome);
    if (req.method === "GET") {
      if (!atual) return responder(404, {});
      if (req.headers["if-none-match"] === atual.sha) return responder(304);
      return responder(200, { sha: atual.sha, encoding: "base64", content: atual.content }, { ETag: atual.sha });
    }
    const { content, sha } = JSON.parse(texto);
    if (atual && !sha) return responder(422, {});
    if ((atual && atual.sha) !== sha) return responder(409, {});
    g.gravacoes += 1;
    g.arquivos.set(nome, { content, sha: crypto.randomUUID() });
    return responder(200, {});
  });
  await new Promise((ok) => { servidor.listen(0, "127.0.0.1", ok); });
  t.after(() => { servidor.closeAllConnections(); servidor.close(); });
  g.nuvem = (token = "certo", computador = "Balcão") => new Nuvem({ repositorio: "dono/dados", obterToken: () => token, computador, arquivoEnviados: path.join(pastaNova(), "e.json"), apiBase: `http://127.0.0.1:${servidor.address().port}` });
  g.computador = () => {
    const nuvem = g.nuvem();
    const seg = new Seguranca(path.join(pastaNova(), "seguranca.json"));
    const cadastro = new CadastroDaLoja({ seguranca: seg, robo: nuvem, dividida: () => true });
    return { nuvem, seg, cadastro, buscar: () => { nuvem.lidaEm = 0; return cadastro.sincronizar(); }, salvar: (d) => cadastro.mudar(seg, () => seg.salvarUsuario(d)), nomes: () => seg.ler().usuarios.map((u) => u.nome) };
  };
  return g;
}

test("funcionário cadastrado em casa entra na loja, e vice-versa, pelo GitHub", async (t) => {
  const g = await github(t);
  const [loja, casa] = [g.computador(), g.computador()];
  await loja.cadastro.mudar(loja.seg, () => loja.seg.criarProprietario({ codigo: "001", nome: "Dono", senha: "1234" }));
  await casa.buscar();
  casa.seg.entrar({ codigo: "001", senha: "1234" });
  const ana = await casa.salvar({ nome: "Ana", cargos: ["Vendedor"], senha: "ana1" });
  await loja.buscar();
  assert.equal(loja.seg.identificar(ana.codigo, "ana1").nome, "Ana");
  await loja.cadastro.mudar(loja.seg, () => loja.seg.removerUsuario(ana.id));
  await casa.buscar();
  assert.deepEqual(casa.nomes(), ["Dono"]);
  const antes = g.gravacoes;
  await Promise.all([casa.buscar(), loja.buscar()]);
  assert.equal(g.gravacoes, antes);                    // só consultar não grava nada
});

test("sem internet entra com a cópia; dois cadastros juntos não se apagam", async (t) => {
  const g = await github(t);
  const [loja, casa] = [g.computador(), g.computador()];
  await loja.cadastro.mudar(loja.seg, () => loja.seg.criarProprietario({ codigo: "001", nome: "Dono", senha: "1234" }));
  await casa.buscar();
  casa.seg.entrar({ codigo: "001", senha: "1234" });
  g.fora = true;
  casa.nuvem.lidaEm = 0;
  await assert.rejects(casa.salvar({ nome: "Ana", cargos: ["Caixa"], senha: "ana1" }), /Sem conexão/);
  assert.deepEqual(casa.nomes(), ["Dono"]);
  g.fora = false;
  const feitos = await Promise.allSettled([casa.salvar({ nome: "Ana", cargos: ["Caixa"], senha: "ana1" }), loja.salvar({ nome: "Bia", cargos: ["Caixa"], senha: "bia1" })]);
  await Promise.all([casa.buscar(), loja.buscar()]);
  assert.deepEqual(casa.nomes(), loja.nomes());
  assert.equal(casa.nomes().length, 1 + feitos.filter((f) => f.status === "fulfilled").length);
});

test("repositório público ou token errado: nada é gravado", async (t) => {
  const g = await github(t);
  await assert.rejects(g.nuvem().testar("errado"), /não tem acesso/);
  await assert.rejects(g.nuvem("errado").funcionarios(), /não tem acesso/);     // e não "cadastro vazio"
  g.privado = false;
  await assert.rejects(g.nuvem().testar("certo"), /está público/);
  const usuarios = [{ id: "a", codigo: "001", nome: "Dono", cargos: ["Proprietário"] }];
  await assert.rejects(g.nuvem().salvarFuncionarios({ base: 0, usuarios }), /está público/);
  assert.equal(g.gravacoes, 0);
});

test("relatórios: só reenvia o que mudou, e outro computador não apaga os da loja", async (t) => {
  const g = await github(t);
  let vendas = 1;
  const robo = {
    diasFechados: async () => [{ dia: "2026-12-24", vendas: 5 }],
    relatorioDoDia: async (dia) => ({ dia, vendas: dia === "2026-12-25" ? vendas : 5 }),
    fechamentos: async () => [{ uid: "f-1", em: "x" }], fechamento: async (uid) => ({ uid, contado: 10 }),
  };
  const loja = g.nuvem();
  await loja.enviarRelatorios(robo, "2026-12-25");
  const casa = g.nuvem();
  assert.equal((await casa.relatorio("2026-12-25")).vendas, 1);
  assert.equal((await casa.relatorio("2026-12-24")).vendas, 5);
  assert.equal(await casa.relatorio("2026-12-01"), null);
  assert.deepEqual(await casa.lista("dias"), [{ dia: "2026-12-24", vendas: 5 }]);
  assert.deepEqual(await casa.fechamento("f-1"), { uid: "f-1", contado: 10 });
  const antes = g.gravacoes;
  await loja.enviarRelatorios(robo, "2026-12-25");
  assert.equal(g.gravacoes, antes);
  vendas = 2;
  await loja.enviarRelatorios(robo, "2026-12-25");
  assert.equal(g.gravacoes, antes + 1);
  assert.equal((await casa.relatorio("2026-12-25")).vendas, 2);
  const outro = g.nuvem("certo", "PC de casa");
  await assert.rejects(outro.enviarRelatorios({ ...robo, diasFechados: async () => [] }, "2026-12-25"), /já são enviados por Balcão/);
  assert.equal(g.gravacoes, antes + 1);
  outro.assumir();
  await outro.enviarRelatorios(robo, "2026-12-25");
  await assert.rejects(loja.enviarRelatorios(robo, "2026-12-25"), /PC de casa/);
});
