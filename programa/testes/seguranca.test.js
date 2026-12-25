// Testes dos funcionários (código + senha + cargo) e da autorização de descontos.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { noLugar, Seguranca } = require("../seguranca.js");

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
  assert.throws(() => seg.salvarUsuario({ ...dono, cargos: ["Gerente", "Caixa"] }), /único proprietário/);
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
  for (const u of dados.usuarios) { delete u.codigo; delete u.cargo; delete u.cargos; u.papel = "proprietario"; }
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

test("o código diz quem é a pessoa e o que ela abre", () => {
  const { seg } = lojaPronta();
  assert.deepEqual(seg.atendente(" 002 "), { nome: "Maria", codigo: "002", cargo: "Caixa", cargos: ["Caixa"], telas: ["caixa"], descontoProprio: 5 });
  assert.equal(seg.atendente("001").descontoProprio, 0);        // o código do patrão sai nos cupons: desconto dele é com senha
  assert.equal(seg.atendente("003").descontoProprio, 0);
  assert.throws(() => seg.atendente("999"), /Não achei/);
  assert.throws(() => seg.atendente(""), /Digite/);
  assert.throws(() => nova().seg.atendente("001"), /Nenhum funcionário/);
});

test("tirar da fila: só a chefia, com senha", () => {
  const { seg } = lojaPronta();
  assert.equal(seg.verificar({ codigo: "001", senha: "1234" }, "tirar").nome, "Alencar");
  assert.equal(seg.verificar({ codigo: "003", senha: "joao1" }, "tirar").nome, "João");
  assert.throws(() => seg.verificar({ codigo: "002", senha: "maria1" }, "tirar"), /Só Gerente/);
  assert.throws(() => seg.verificar({ codigo: "001", senha: "" }, "tirar"), /incorretos/);
});

test("cada cargo abre só o que é dele", () => {
  const { seg } = lojaPronta();
  seg.entrar({ codigo: "001", senha: "1234" });
  for (const [codigo, cargo] of [["V", "Vendedor"], ["G", "Galpão"], ["X", "Entregador"]]) seg.salvarUsuario({ codigo, nome: cargo, cargo, senha: "1234" });
  const abre = (codigo) => ["consulta", "caixa", "galpao", "produtos"].map((t) => { try { return Boolean(seg.atendente(codigo, t)); } catch (e) { assert.match(e.message, /não abre/); return false; } });
  assert.deepEqual(["001", "002", "V", "G", "X"].map(abre), [[true, true, true, true], [false, true, false, false], [true, true, false, false], [false, false, true, false], [true, true, false, false]]);
});

test("funcionário com mais de uma função abre o que cada uma abre, uma parte de cada vez", () => {
  const { seg } = lojaPronta();
  seg.entrar({ codigo: "001", senha: "1234" });
  const rui = seg.salvarUsuario({ codigo: "R", nome: "Rui", cargos: ["galpao", "Vendedor", "caixa", "Caixa"], senha: "1234", descontoMaximo: 3 });
  assert.deepEqual([rui.cargos, rui.cargo], [["Caixa", "Galpão", "Vendedor"], "Caixa, Galpão e Vendedor"]);
  const quem = seg.entrarNaTela({ codigo: "R", senha: "1234" }, "galpao");
  assert.deepEqual([noLugar(quem, "galpao").telas, noLugar(quem, "caixa").telas], [["galpao"], ["caixa"]]);
  const vendendo = noLugar(quem, "consulta");
  assert.deepEqual([vendendo.telas.includes("caixa"), vendendo.telas.includes("galpao"), vendendo.todas.includes("galpao"), vendendo.todas.includes("estoque")], [false, false, true, false]);
  // caixa e galpão, sem vender
  const teo = seg.salvarUsuario({ codigo: "T", nome: "Téo", cargos: ["Caixa", "Galpão"], senha: "1234" });
  assert.deepEqual(seg.atendente("T").telas, ["galpao", "caixa"]);
  assert.throws(() => seg.atendente("T", "consulta"), /Téo \(Caixa e Galpão\) não abre as Vendas/);
  assert.throws(() => seg.salvarUsuario({ ...teo, cargos: [] }), /pelo menos uma função/);
  // gerente que também vende continua sendo da chefia
  seg.salvarUsuario({ ...teo, cargos: ["Vendedor", "Gerente"] });
  assert.equal(seg.verificar({ codigo: "T", senha: "1234" }, "tirar").nome, "Téo");
  assert.throws(() => seg.verificar({ codigo: "T", senha: "1234" }, "cadastrar"), /não pode cadastrar/);
  // dono que também fica no caixa continua dono
  const dono = seg.listar().find((u) => u.codigo === "001");
  assert.deepEqual([seg.salvarUsuario({ ...dono, cargos: ["Caixa", "Proprietário"] }).proprietario, seg.temProprietario()], [true, true]);
});

test("todo funcionário tem senha, e só entra com ela", () => {
  const { seg } = lojaPronta();
  assert.deepEqual([seg.entrarNaTela({ codigo: "002", senha: "maria1" }, "caixa").nome, seg.estadoSessao()], ["Maria", null]);
  for (const senha of ["", undefined, "errada"]) assert.throws(() => seg.entrarNaTela({ codigo: "002", senha }, "caixa"), /incorretos/);
  assert.throws(() => seg.entrarNaTela({ codigo: "002", senha: "maria1" }, "consulta"), /não abre as Vendas/);
  assert.throws(() => seg.entrarNaTela({ codigo: "", senha: "x" }, "caixa"), /Digite/);
  seg.entrar({ codigo: "001", senha: "1234" });
  assert.throws(() => seg.salvarUsuario({ nome: "Zé", cargo: "Vendedor" }), /senha precisa/);
  const ze = seg.salvarUsuario({ nome: "Zé", cargo: "Vendedor", senha: "zeze", descontoMaximo: 3 });
  assert.equal(seg.entrarNaTela({ codigo: ze.codigo, senha: "zeze" }, "consulta").descontoProprio, 3);
  const dados = seg.ler();                         // cadastro antigo sem senha
  delete dados.usuarios.find((u) => u.id === ze.id).hash;
  seg.gravar(dados);
  assert.throws(() => seg.entrarNaTela({ codigo: ze.codigo, senha: "zeze" }, "consulta"), /ainda não tem senha/);
  assert.throws(() => seg.salvarUsuario({ ...ze, senha: undefined }), /Cadastre uma senha/);
});

test("apagar histórico: só proprietário passa na conferência", () => {
  const { seg } = lojaPronta();
  assert.equal(seg.verificar({ codigo: "001", senha: "1234" }, "proprietario").nome, "Alencar");
  assert.throws(() => seg.verificar({ codigo: "003", senha: "joao1" }, "proprietario"), /não é proprietário/);   // Administrativo
  assert.throws(() => seg.verificar({ codigo: "002", senha: "maria1" }, "proprietario"), /não é proprietário/);  // Caixa
});

test("vendedor faz uma coisa de cada vez: Vendas ou Caixa; a chefia abre tudo", () => {
  const vendedor = { cargo: "Vendedor" };
  assert.deepEqual(noLugar(vendedor, "caixa").telas, ["caixa"]);
  assert.deepEqual([noLugar(vendedor, "consulta").telas.includes("caixa"), noLugar(vendedor, "consulta").todas.includes("caixa")], [false, true]);
  assert.deepEqual([noLugar({ cargo: "Caixa" }, "caixa").telas, noLugar({ cargo: "Gerente" }, "caixa").telas.includes("consulta")], [["caixa"], true]);
});
