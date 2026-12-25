"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { Chatbot, trazerDoZapPedidos } = require("../chatbot.js");
const { RoboWhatsapp } = require("../robo.js");

const pastaNova = () => fs.mkdtempSync(path.join(os.tmpdir(), "alenc-chatbot-"));
const portaDoSistema = () => new Promise((ok) => { const s = net.createServer().listen(0, "0.0.0.0", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const pref = (aqui, robo = null) => ({ chatbotAqui: () => aqui, robo: () => robo });

test("sem escolha, ou com o robô em outro computador, nada roda aqui", () => {
  const criarRobo = () => { throw new Error("não devia ligar"); };
  const nenhum = new Chatbot({ pasta: "x", pastaAntiga: "y", preferencias: pref(false), criarRobo });
  assert.equal(nenhum.estado().situacao, "escolher");
  assert.equal(nenhum.endereco(), null);
  const ligacao = { endereco: "http://192.168.0.10:3210", chave: "k" };
  const outro = new Chatbot({ pasta: "x", pastaAntiga: "y", preferencias: pref(false, ligacao), criarRobo });
  assert.equal(outro.endereco(), ligacao.endereco);
  assert.deepEqual(outro.ligacao(), ligacao);
});

test("traz os dados do Zap Pedidos uma vez, sem apagar os antigos", async () => {
  const antiga = pastaNova();
  const nova = path.join(pastaNova(), "chatbot");
  const dados = path.join("dados", "cervejao-alencar");
  assert.equal(await trazerDoZapPedidos(antiga, nova), false);
  fs.mkdirSync(path.join(antiga, dados, "whatsapp"), { recursive: true });
  fs.writeFileSync(path.join(antiga, dados, "banco.sqlite"), "conversas");
  fs.writeFileSync(path.join(antiga, dados, "whatsapp", "creds.json"), "{}");
  assert.equal(await trazerDoZapPedidos(antiga, nova), true);
  assert.equal(fs.readFileSync(path.join(nova, dados, "banco.sqlite"), "utf8"), "conversas");
  assert.ok(fs.existsSync(path.join(nova, dados, "whatsapp", "creds.json")) && fs.existsSync(path.join(antiga, dados, "banco.sqlite")));
  assert.equal(await trazerDoZapPedidos(antiga, nova), false);
});

test("porta ocupada vira aviso; livre, o Televendas fala com o robô de verdade", async () => {
  const porta = await portaDoSistema();
  const ocupa = net.createServer();
  await new Promise((ok) => { ocupa.listen(porta, "0.0.0.0", ok); });
  // o robô copiado, com um catálogo local para o teste não usar a internet
  const criarRobo = (o) => {
    const robo = require("../chatbot/src/robo.js").criarRobo(o);
    robo.loja.catalogo = { tipo: "arquivo", caminho: path.join(__dirname, "..", "..", "data", "produtos_e_precos.json") };
    return robo;
  };
  const chatbot = new Chatbot({ pasta: pastaNova(), pastaAntiga: "nao-existe", preferencias: pref(true), porta, criarRobo });
  await chatbot.ligar();
  assert.equal(chatbot.estado().situacao, "erro");
  assert.match(chatbot.estado().mensagem, /já está aberto/);
  await new Promise((ok) => { ocupa.close(ok); });
  await chatbot.ligar();
  assert.deepEqual(chatbot.estado(), { modo: "aqui", situacao: "ligado", mensagem: "" });
  assert.match(chatbot.codigoInicial(), /^\d{6}$/);
  assert.deepEqual(await new RoboWhatsapp({ obter: () => chatbot.ligacao() }).pedidos(), []);
  await chatbot.parar();
  assert.equal(chatbot.ligacao(), null);
});
