// Os mesmos funcionários em todos os computadores, com o servidor de verdade no meio.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Seguranca } = require("../seguranca.js");
const { CadastroDaLoja } = require("../funcionarios.js");
const { RoboWhatsapp } = require("../robo.js");
const { Banco } = require("../chatbot/src/banco.js");
const { Acesso } = require("../chatbot/src/acesso.js");
const { Funcionarios } = require("../chatbot/src/funcionarios.js");
const { criarServidor } = require("../chatbot/src/servidor.js");

const pastaNova = () => fs.mkdtempSync(path.join(os.tmpdir(), "alenc-func-"));

async function loja(t) {
  const banco = new Banco(":memory:");
  const robo = { banco, acesso: new Acesso(banco), funcionarios: new Funcionarios(banco), loja: { id: "cervejao-alencar", nome: "Loja" }, atendimento: {}, opcoes: {}, catalogo: {} };
  const servidor = criarServidor(robo);
  await new Promise((ok) => { servidor.listen(0, "127.0.0.1", ok); });
  t.after(() => { servidor.closeAllConnections(); servidor.close(); });
  const certo = { endereco: `http://127.0.0.1:${servidor.address().port}`, chave: robo.acesso.chavePrograma() };
  const computador = () => {
    const pc = { ligacao: certo, dividida: true, mudou: 0 };
    pc.seg = new Seguranca(path.join(pastaNova(), "seguranca.json"));
    pc.cadastro = new CadastroDaLoja({ seguranca: pc.seg, robo: new RoboWhatsapp({ obter: () => pc.ligacao }), dividida: () => pc.dividida, aoMudar: () => { pc.mudou += 1; } });
    pc.dono = (nome = "Dono", codigo = "001") => pc.cadastro.mudar(pc.seg, () => pc.seg.criarProprietario({ codigo, nome, senha: "1234" }));
    pc.salvar = (dados) => pc.cadastro.mudar(pc.seg, () => pc.seg.salvarUsuario(dados));
    pc.nomes = () => pc.seg.ler().usuarios.map((u) => `${u.codigo} ${u.nome}`);
    return pc;
  };
  return { computador, robo };
}

test("cadastrou em casa, entra na loja; mudou ou apagou na loja, vale em casa", async (t) => {
  const { computador } = await loja(t);
  const [balcao, casa] = [computador(), computador()];
  await balcao.dono();
  await casa.cadastro.sincronizar();                    // programa novo: recebe todos sem criar proprietário
  assert.deepEqual(casa.nomes(), ["001 Dono"]);
  casa.seg.entrar({ codigo: "001", senha: "1234" });
  const ana = await casa.salvar({ nome: "Ana", cargos: ["Vendedor", "Caixa"], senha: "ana1" });
  await balcao.cadastro.sincronizar();
  assert.equal(balcao.seg.entrarNaTela({ codigo: ana.codigo, senha: "ana1" }, "consulta").nome, "Ana");
  await balcao.salvar({ ...ana, nome: "Ana Paula", senha: "nova1" });
  await casa.cadastro.sincronizar();
  assert.throws(() => casa.seg.identificar(ana.codigo, "ana1"), /incorretos/);
  assert.equal(casa.seg.identificar(ana.codigo, "nova1").nome, "Ana Paula");
  await balcao.cadastro.mudar(balcao.seg, () => balcao.seg.removerUsuario(ana.id));
  await casa.cadastro.sincronizar();
  assert.deepEqual(casa.nomes(), ["001 Dono"]);
  const { mudou } = casa;
  await casa.cadastro.sincronizar();
  assert.equal(casa.mudou, mudou);                      // nada novo: não mexe em nada
});

test("na primeira ligação ninguém some: junta os dois cadastros e avisa o código que mudou", async (t) => {
  const { computador } = await loja(t);
  const [balcao, casa] = [computador(), computador()];
  await balcao.dono();
  await balcao.salvar({ codigo: "002", nome: "Bia", cargos: ["Caixa"], senha: "bia1" });
  casa.dividida = false;
  await casa.dono("DONO");
  await casa.salvar({ codigo: "002", nome: "Zeca", cargos: ["Galpão"], senha: "zeca" });
  await casa.salvar({ codigo: "007", nome: "Rui", cargos: ["Vendedor"], senha: "rui1" });
  casa.dividida = true;
  await casa.cadastro.sincronizar();
  await balcao.cadastro.sincronizar();
  assert.deepEqual(casa.nomes(), ["001 Dono", "002 Bia", "008 Zeca", "007 Rui"]);
  assert.deepEqual(balcao.nomes(), casa.nomes());
  assert.deepEqual(casa.cadastro.trocados(), [{ nome: "Zeca", de: "002", para: "008" }]);
  assert.equal(balcao.seg.identificar("008", "zeca").nome, "Zeca");
});

test("sem o servidor: todos entram com a cópia, mas cadastrar avisa e não muda nada", async (t) => {
  const { computador } = await loja(t);
  const [balcao, casa] = [computador(), computador()];
  await balcao.dono();
  await casa.cadastro.sincronizar();
  const certo = casa.ligacao;
  casa.ligacao = { ...certo, endereco: "http://127.0.0.1:9" };
  casa.seg.entrar({ codigo: "001", senha: "1234" });
  await assert.rejects(casa.salvar({ nome: "Ana", cargos: ["Caixa"], senha: "ana1" }), /não consegui falar com o servidor/);
  assert.deepEqual(casa.nomes(), ["001 Dono"]);
  casa.ligacao = certo;
  // dois cadastros ao mesmo tempo, em computadores diferentes: os dois ficam, com códigos diferentes
  balcao.seg.entrar({ codigo: "001", senha: "1234" });
  const feitos = await Promise.allSettled([casa.salvar({ nome: "Ana", cargos: ["Caixa"], senha: "ana1" }), balcao.salvar({ nome: "Bia", cargos: ["Caixa"], senha: "bia1" })]);
  assert.ok(feitos.some((f) => f.status === "fulfilled"));
  await Promise.all([casa, balcao].map((c) => c.cadastro.sincronizar()));
  assert.deepEqual(casa.nomes(), balcao.nomes());
  assert.equal(casa.nomes().length, 1 + feitos.filter((f) => f.status === "fulfilled").length);
});

test("chave errada não lê nem muda o cadastro", async (t) => {
  const { computador, robo } = await loja(t);
  const balcao = computador();
  await balcao.dono();
  const estranho = computador();
  estranho.ligacao = { ...estranho.ligacao, chave: "errada" };
  await assert.rejects(estranho.cadastro.sincronizar(), /chave/);
  assert.equal(robo.funcionarios.ler().versao, 1);
});
