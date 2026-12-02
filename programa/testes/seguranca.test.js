// Testes dos funcionários (código + senha + cargo) e da autorização de descontos.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Seguranca } = require("../seguranca.js");

function nova(relogio = { agora: Date.now() }) {
  const arquivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "alenc-seg-")), "seguranca.json");
  return { seg: new Seguranca(arquivo, () => relogio.agora), arquivo, relogio };
}

function lojaPronta() {
  const tudo = nova();
  tudo.seg.criarProprietario({ codigo: "001", nome: "Alencar", senha: "1234" });
  tudo.seg.salvarUsuario({ nome: "Maria", cargo: "Caixa", senha: "maria1", descontoMaximo: 5, podeCadastrar: false });
  tudo.seg.salvarUsuario({ nome: "João", cargo: "Administrativo", senha: "joao1", descontoMaximo: 10, podeCadastrar: true });
  tudo.seg.sair();
  return tudo;
}

test("primeiro proprietário: uma vez só, e a senha nunca fica em texto no arquivo", () => {
  const { seg, arquivo } = nova();
  assert.equal(seg.temProprietario(), false);
  const sessao = seg.criarProprietario({ codigo: "001", nome: "Alencar", senha: "1234" });
  assert.equal(sessao.cargo, "Proprietário");
  assert.equal(sessao.proprietario, true);
  assert.throws(() => seg.criarProprietario({ nome: "Outro", senha: "9999" }), /Já existe proprietário/);
  const conteudo = fs.readFileSync(arquivo, "utf8");
  assert.ok(!conteudo.includes('"1234"'));
});

test("cada funcionário ganha um código próprio que não se repete; só o proprietário muda o código", () => {
  const { seg } = lojaPronta();
  seg.entrar({ codigo: "001", senha: "1234" });
  const lista = seg.listar();
  assert.deepEqual(lista.map((u) => u.codigo), ["001", "002", "003"]);
  assert.throws(() => seg.salvarUsuario({ codigo: "002", nome: "Zé", cargo: "Vendedor", senha: "zeze" }), /já é de outro funcionário/);
  const maria = lista.find((u) => u.nome === "Maria");
  assert.equal(seg.salvarUsuario({ ...maria, codigo: "099" }).codigo, "099");
  assert.throws(() => seg.salvarUsuario({ ...maria, codigo: "003" }), /já é de outro funcionário/);
  // senhas iguais em pessoas diferentes são aceitas: quem identifica é o código
  assert.equal(seg.salvarUsuario({ codigo: "c10", nome: "Zé", cargo: "vendedor", senha: "maria1" }).codigo, "C10");
});

test("entrar é com código + senha; permissões dependem da pessoa", () => {
  const { seg } = lojaPronta();
  assert.throws(() => seg.entrar({ codigo: "002", senha: "1234" }), /incorretos/);   // senha de outro
  seg.entrar({ codigo: "002", senha: "maria1" });
  assert.throws(() => seg.listar(), /não é proprietário/);
  assert.throws(() => seg.exigir("cadastrar"), /Caixa\) não pode cadastrar/);
  seg.entrar({ codigo: "003", senha: "joao1" });
  assert.equal(seg.exigir("cadastrar").nome, "João");
  seg.sair();
  assert.throws(() => seg.exigir("cadastrar"), /Entre com o código/);
});

test("vários proprietários; o último não pode ser apagado nem perder o cargo", () => {
  const { seg } = lojaPronta();
  seg.entrar({ codigo: "001", senha: "1234" });
  const socio = seg.salvarUsuario({ nome: "Sócio", cargo: "proprietario", senha: "socio1", descontoMaximo: 3 });
  assert.equal(socio.cargo, "Proprietário");
  assert.equal(socio.descontoMaximo, 100);   // proprietário pode tudo
  seg.removerUsuario(socio.id);
  const dono = seg.listar().find((u) => u.codigo === "001");
  assert.throws(() => seg.removerUsuario(dono.id), /único proprietário/);
  assert.throws(() => seg.salvarUsuario({ ...dono, cargo: "Gerente" }), /único proprietário/);
});

test("desconto respeita o limite de quem autoriza; autorização vale uma vez e por 10 minutos", () => {
  const { seg, relogio } = lojaPronta();
  assert.throws(() => seg.autorizarDesconto({ codigo: "002", senha: "maria1", percentual: 8 }), /no máximo 5%/);
  const ok = seg.autorizarDesconto({ codigo: "002", senha: "maria1", percentual: 5 });
  assert.equal(ok.codigo, "002");
  assert.equal(seg.conferirAutorizacao(ok.id).cargo, "Caixa");
  seg.consumirAutorizacao(ok.id);
  assert.throws(() => seg.conferirAutorizacao(ok.id), /venceu/);

  const dono = seg.autorizarDesconto({ codigo: "001", senha: "1234", percentual: 40 });
  relogio.agora += 11 * 60 * 1000;
  assert.throws(() => seg.conferirAutorizacao(dono.id), /venceu/);
});

test("5 tentativas erradas seguidas bloqueiam por 30 segundos", () => {
  const { seg, relogio } = lojaPronta();
  for (let i = 0; i < 5; i++) assert.throws(() => seg.entrar({ codigo: "001", senha: "errada" }), /incorretos/);
  assert.throws(() => seg.entrar({ codigo: "001", senha: "1234" }), /Espere/);
  relogio.agora += 31 * 1000;
  assert.equal(seg.entrar({ codigo: "001", senha: "1234" }).nome, "Alencar");
});

test("arquivo da versão anterior (sem código nem cargo) ganha código e cargo sozinho", () => {
  const { seg, arquivo } = nova();
  seg.criarProprietario({ nome: "Alencar", senha: "1234" });
  const dados = JSON.parse(fs.readFileSync(arquivo, "utf8"));
  for (const u of dados.usuarios) { delete u.codigo; delete u.cargo; u.papel = "proprietario"; }
  fs.writeFileSync(arquivo, JSON.stringify(dados));
  assert.equal(seg.entrar({ codigo: "001", senha: "1234" }).cargo, "Proprietário");
});

test("cadastrar produto: só Proprietário e Administrativo, conferindo código + senha na hora", () => {
  const { seg } = lojaPronta();
  assert.equal(seg.verificar({ codigo: "003", senha: "joao1" }, "cadastrar").nome, "João");      // Administrativo
  assert.equal(seg.verificar({ codigo: "001", senha: "1234" }, "cadastrar").nome, "Alencar");    // Proprietário
  assert.throws(() => seg.verificar({ codigo: "002", senha: "maria1" }, "cadastrar"), /Só Proprietário e Administrativo/);
  assert.throws(() => seg.verificar({ codigo: "003", senha: "errada" }, "cadastrar"), /incorretos/);
  assert.equal(seg.estadoSessao(), null);   // conferir não deixa ninguém "logado"
});

test("operador do caixa: entra com código + senha e acompanha mudanças do cadastro", () => {
  const { seg } = lojaPronta();
  assert.equal(seg.operadorAtual(), null);
  assert.equal(seg.entrarOperador({ codigo: "002", senha: "maria1" }).nome, "Maria");
  seg.entrar({ codigo: "001", senha: "1234" });
  const maria = seg.listar().find((u) => u.codigo === "002");
  seg.salvarUsuario({ ...maria, codigo: "010" });
  assert.equal(seg.operadorAtual().codigo, "010");
  seg.removerUsuario(maria.id);
  assert.equal(seg.operadorAtual(), null);
});

test("apagar histórico: só proprietário passa na conferência", () => {
  const { seg } = lojaPronta();
  assert.equal(seg.verificar({ codigo: "001", senha: "1234" }, "proprietario").nome, "Alencar");
  assert.throws(() => seg.verificar({ codigo: "003", senha: "joao1" }, "proprietario"), /não é proprietário/);   // Administrativo
  assert.throws(() => seg.verificar({ codigo: "002", senha: "maria1" }, "proprietario"), /não é proprietário/);  // Caixa
});
