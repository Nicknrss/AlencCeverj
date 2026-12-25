// Junta as peças: loja, catálogo, banco, transcrição, WhatsApp e painel.
"use strict";

const os = require("node:os");
const path = require("node:path");
const QRCode = require("qrcode");
const { RAIZ, carregarLoja, Opcoes } = require("./loja.js");
const { Banco } = require("./banco.js");
const { Catalogo } = require("./catalogo.js");
const { Interpretador } = require("./interpretador.js");
const { Transcritor } = require("./transcricao.js");
const { instalarWhisper } = require("./instalar-whisper.js");
const { Atendimento } = require("./atendimento.js");
const { Acesso } = require("./acesso.js");
const { FilaCaixa } = require("./caixa.js");
const { Estoque } = require("./estoque.js");
const { Funcionarios } = require("./funcionarios.js");
const { CanalQrCode } = require("./canais/qrcode.js");
const { CanalOficial } = require("./canais/oficial.js");
const { criarServidor } = require("./servidor.js");

// endereços deste computador na rede da loja, para abrir o painel no celular
const enderecosDaRede = () => Object.values(os.networkInterfaces()).flat()
  .filter((r) => r.family === "IPv4" && !r.internal && /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(r.address)).map((r) => r.address);

function criarRobo({ nomeLoja, pastaDados, pastaWhisper = path.join(RAIZ, "whisper"), transcritor }) {
  const loja = carregarLoja(nomeLoja);
  const pasta = pastaDados || path.join(RAIZ, "dados", nomeLoja);
  const banco = new Banco(path.join(pasta, "banco.sqlite"));
  const opcoes = new Opcoes(banco, loja);
  const catalogo = new Catalogo();
  const ouvido = transcritor || new Transcritor({ pasta: pastaWhisper, vocabulario: loja.vocabulario });
  const interpretador = new Interpretador({ catalogo, opcoes: () => opcoes.obter() });
  let instalacao = null;      // { porcento, erro } enquanto baixa o Whisper
  let porta = 0;
  let canal = null;
  let servidor = null;
  let relogio = null;      // à meia-noite fecha o relatório do dia
  const fecharDias = () => { try { robo.caixa.fecharDias(); } catch (e) { console.error(`Relatório do dia: ${e.message}`); } };

  const avisar = (id) => { if (servidor) servidor.avisar(id); };
  const atendimento = new Atendimento({
    banco, catalogo, interpretador, loja, avisar, opcoes: () => opcoes.obter(), transcrever: (audio) => ouvido.transcrever(audio),
    enviar: (conversa, texto) => {
      if (conversa.canal === "teste") return null;              // conversa de teste do painel: não sai daqui
      if (!canal || canal.tipo !== conversa.canal) throw new Error("O WhatsApp desta conversa está desligado.");
      return canal.enviar(conversa, texto);
    },
  });

  function criarCanal(tipo) {
    const ligacoes = { aoReceber: (m) => atendimento.receber(m), aoResponderPorFora: (m) => atendimento.respondidoPorFora(m), aoMudar: () => avisar(null) };
    const novo = tipo === "qrcode"
      ? new CanalQrCode({ pasta: path.join(pasta, "whatsapp"), ...ligacoes })
      : new CanalOficial({
        token: process.env.META_TOKEN, idTelefone: process.env.META_ID_TELEFONE, segredoApp: process.env.META_SEGREDO_APP,
        verificacao: process.env.META_VERIFICACAO, versao: process.env.META_VERSAO || "v25.0", ...ligacoes,
      });
    novo.tipo = tipo;
    return novo;
  }

  const robo = {
    loja, banco, opcoes, catalogo, atendimento, acesso: new Acesso(banco), caixa: new FilaCaixa(banco), estoque: new Estoque(banco), funcionarios: new Funcionarios(banco),

    async trocarCanal() {
      if (canal) await canal.parar();
      const tipo = opcoes.obter().canal;
      canal = tipo === "nenhum" ? null : criarCanal(tipo);
      if (canal) await canal.iniciar();
    },

    async desconectar() {
      if (!canal || canal.tipo !== "qrcode") throw new Error("Só dá para desconectar o WhatsApp por QR Code.");
      await canal.parar({ esquecer: true });
      opcoes.salvar({ canal: "nenhum" });
      canal = null;
      avisar(null);
    },

    canalOficial: () => (canal && canal.tipo === "oficial" ? canal : null),

    situacao() {
      return {
        canal: opcoes.obter().canal, whatsapp: canal ? canal.estado() : { conectado: false, situacao: "desligado", qr: null },
        catalogo: catalogo.estado(), audio: ouvido.pronto(), instalacaoAudio: instalacao, roboLigado: opcoes.obter().roboLigado,
      };
    },

    // baixa o Whisper sem travar o painel; o andamento aparece em situacao()
    instalarAudio(qual) {
      if (instalacao && !instalacao.erro) throw new Error("Já está baixando.");
      if (!["grande", "pequeno"].includes(qual)) throw new Error("Modelo inválido.");
      instalacao = { porcento: 0, erro: null };
      avisar(null);
      instalarWhisper({ pasta: pastaWhisper, qual, aoAndar: (p) => { if (p > instalacao.porcento) { instalacao.porcento = p; if (p % 5 === 0) avisar(null); } } })
        .then(() => { instalacao = null; }, (e) => { console.error(`Whisper: ${e.message}`); instalacao = { porcento: 0, erro: e.message }; })
        .finally(() => avisar(null));
    },

    // onde abrir o painel no celular, com QR Code para apontar a câmera
    async enderecos() {
      const publico = opcoes.obter().enderecoPublico;
      const lista = [...(publico ? [{ url: publico, fora: true }] : []), ...enderecosDaRede().map((ip) => ({ url: `http://${ip}:${porta}`, fora: false }))];
      return Promise.all(lista.map(async (e) => ({ ...e, qr: await QRCode.toDataURL(e.url, { margin: 2, width: 360 }) })));
    },

    // conversa de mentira, para o dono ver como o robô responde
    simular({ texto, audio }) {
      const base = { id: "teste", canal: "teste", nome: "Cliente de teste", telefone: "" };
      const tarefa = audio
        ? atendimento.receber({ ...base, tipo: "audio", audio: async () => Buffer.from(String(audio), "base64") })
        : atendimento.receber({ ...base, tipo: "texto", texto: String(texto || "").trim().slice(0, 4000) || "oi" });
      tarefa.catch((e) => console.error(`Teste: ${e.message}`));
    },

    async iniciar(portaPedida, endereco = "0.0.0.0") {
      await catalogo.iniciar(loja.catalogo, pasta, RAIZ);
      if (!catalogo.produtos.length) console.error("Atenção: o catálogo está vazio. Confira a internet e o arquivo da loja.");
      servidor = criarServidor(robo);
      await new Promise((ok, erro) => { servidor.once("error", erro); servidor.listen(portaPedida, endereco, ok); });
      porta = servidor.address().port;
      robo.trocarCanal().catch((e) => console.error(`WhatsApp: ${e.message}`));
      atendimento.retomar();
      fecharDias();
      relogio = setInterval(fecharDias, 60000);
      relogio.unref();
      return servidor;
    },

    async parar() {
      clearInterval(relogio);
      atendimento.parar();
      catalogo.parar();
      if (canal) await canal.parar();
      if (servidor) { const s = servidor; await new Promise((ok) => { s.close(ok); s.closeAllConnections(); }); }
      banco.fechar();
    },
  };
  return robo;
}

module.exports = { criarRobo, enderecosDaRede };
