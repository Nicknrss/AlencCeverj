// Aba Chatbot: o robô do WhatsApp (pasta chatbot/, cópia do projeto zap-pedidos) e o painel dele.
//
// Só UM computador da loja roda o robô, porque a ligação com o WhatsApp é uma só. Nos outros, a aba
// abre o painel daquele computador pela rede (o endereço é o mesmo de Configurações).
// O painel é a mesma página do telefone, com login próprio, numa área separada da janela (WebContentsView):
// ele não enxerga o resto do programa.

"use strict";

const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const LOJA = "cervejao-alencar";
const PORTA = 3210;

function portaLivre(porta) {
  return new Promise((resolver) => {
    const s = net.createServer();
    s.once("error", () => resolver(false));
    s.listen(porta, "0.0.0.0", () => s.close(() => resolver(true)));
  });
}

// Quem já usava o aplicativo Zap Pedidos separado continua com as conversas, os acessos e o WhatsApp ligado.
// Copia (não apaga nada) e só na primeira vez. A pasta do robô é a última: se parar no meio, tenta de novo.
async function trazerDoZapPedidos(antiga, nova) {
  const dados = path.join("dados", LOJA);
  if (fs.existsSync(path.join(nova, dados)) || !fs.existsSync(path.join(antiga, dados, "banco.sqlite"))) return false;
  fs.mkdirSync(path.join(nova, "dados"), { recursive: true });
  if (fs.existsSync(path.join(antiga, ".env"))) fs.copyFileSync(path.join(antiga, ".env"), path.join(nova, ".env"));
  for (const item of ["whisper", dados]) {
    if (!fs.existsSync(path.join(antiga, item))) continue;
    const parcial = path.join(nova, `${item}.copiando`);
    await fs.promises.rm(parcial, { recursive: true, force: true });
    await fs.promises.cp(path.join(antiga, item), parcial, { recursive: true });
    await fs.promises.rm(path.join(nova, item), { recursive: true, force: true });
    await fs.promises.rename(parcial, path.join(nova, item));
  }
  return true;
}

class Chatbot {
  // anexo: as telas do programa para o telefone, no mesmo endereço (telefone.js)
  // funcionarios(daqui): de onde sai a lista de funcionários (main.js troca pela do GitHub)
  // preferencias: { chatbotAqui(), robo() }; criarRobo e porta: trocados nos testes
  constructor({ pasta, pastaAntiga, preferencias, aoMudar = () => {}, porta = PORTA, criarRobo, anexo = null, funcionarios = null }) {
    Object.assign(this, { pasta, pastaAntiga, preferencias, aoMudar, porta, anexo, funcionarios });
    this.criarRobo = criarRobo || ((o) => require("./chatbot/src/robo.js").criarRobo(o));   // só carrega se for usar
    this.robo = null;
    this.ligando = null;
    this.erro = "";
  }

  // { modo: "aqui" | "outro" | null, situacao: "ligado" | "ligando" | "erro" | "escolher", mensagem }
  estado() {
    if (this.preferencias.chatbotAqui()) return { modo: "aqui", situacao: this.robo ? "ligado" : this.erro ? "erro" : "ligando", mensagem: this.erro };
    return this.preferencias.robo() ? { modo: "outro", situacao: "ligado", mensagem: "" } : { modo: null, situacao: "escolher", mensagem: "" };
  }

  // endereço do painel para abrir na aba (null = nada para mostrar ainda)
  endereco() {
    if (this.robo) return `http://localhost:${this.porta}`;
    const { modo } = this.estado();
    return modo === "outro" ? this.preferencias.robo().endereco : null;
  }

  codigoInicial() { return this.robo ? this.robo.acesso.codigoInicial : null; }

  // por onde o Televendas busca os pedidos aprovados
  ligacao() {
    if (this.robo) return { endereco: `http://127.0.0.1:${this.porta}`, chave: this.robo.acesso.chavePrograma() };
    return this.preferencias.chatbotAqui() ? null : this.preferencias.robo();
  }

  ligar() {
    if (this.robo) return Promise.resolve();
    this.ligando = this.ligando || this.tentarLigar().finally(() => { this.ligando = null; this.aoMudar(); });
    return this.ligando;
  }

  async tentarLigar() {
    this.erro = "";
    this.aoMudar();
    let novo = null;
    try {
      if (!(await portaLivre(this.porta))) throw new Error("O aplicativo Zap Pedidos já está aberto neste computador. Clique com o botão direito no ícone dele, perto do relógio, escolha \"Desligar o robô e sair\" e tente de novo.");
      await trazerDoZapPedidos(this.pastaAntiga, this.pasta);
      const env = path.join(this.pasta, ".env");          // chaves da Meta, só para quem usa a API oficial
      if (fs.existsSync(env)) process.loadEnvFile(env);
      novo = this.criarRobo({ nomeLoja: LOJA, pastaDados: path.join(this.pasta, "dados", LOJA), pastaWhisper: path.join(this.pasta, "whisper") });
      novo.anexo = this.anexo;
      if (this.funcionarios) novo.funcionarios = this.funcionarios(novo.funcionarios);
      await novo.iniciar(this.porta);
      this.robo = novo;
    } catch (erro) {
      if (novo) await novo.parar().catch(() => {});
      this.erro = erro.message;
    }
  }

  async parar() {
    if (this.ligando) await this.ligando;
    const { robo } = this;
    this.robo = null;
    this.erro = "";
    if (robo) await robo.parar();
  }
}

module.exports = { Chatbot, trazerDoZapPedidos };
