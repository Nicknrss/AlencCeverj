// WhatsApp pelo QR Code (igual ao WhatsApp Web), com a biblioteca Baileys.
// NÃO é oficial: contraria os termos do WhatsApp e o número pode ser bloqueado. Use com um número de teste primeiro.
"use strict";

const fs = require("node:fs");
const pino = require("pino");
const QRCode = require("qrcode");

const ATRASADA = 30 * 60;   // segundos

// O que interessa de uma mensagem do WhatsApp: { tipo, texto }
function lerConteudo(conteudo) {
  if (!conteudo) return null;
  const texto = conteudo.conversation || conteudo.extendedTextMessage?.text;
  if (texto) return { tipo: "texto", texto };
  if (conteudo.audioMessage) return { tipo: "audio", texto: "" };
  const outros = { imageMessage: "Foto", videoMessage: "Vídeo", documentMessage: "Documento", locationMessage: "Localização", contactMessage: "Contato" };
  for (const [chave, nome] of Object.entries(outros)) {
    if (conteudo[chave]) return { tipo: "outro", texto: [nome, conteudo[chave].caption].filter(Boolean).join(": ") };
  }
  return null;   // reação, figurinha, aviso do sistema: ignora
}

class CanalQrCode {
  constructor({ pasta, aoReceber, aoResponderPorFora, aoMudar, registrar = console }) {
    Object.assign(this, { pasta, aoReceber, aoResponderPorFora, aoMudar, registrar });
    this.situacao = { conectado: false, situacao: "desligado", qr: null, numero: null };
    this.enviadas = new Set();
    this.tentativas = 0;
  }

  mudar(mudancas) { Object.assign(this.situacao, mudancas); this.aoMudar(); }

  async iniciar() {
    this.ligado = true;
    const b = this.b = await import("baileys");
    fs.mkdirSync(this.pasta, { recursive: true });
    const { state, saveCreds } = await b.useMultiFileAuthState(this.pasta);
    if (!this.ligado) return;
    this.mudar({ situacao: "conectando", qr: null });
    const log = pino({ level: "silent" });
    const sock = this.sock = b.makeWASocket({
      auth: state, logger: log, markOnlineOnConnect: false, syncFullHistory: false,
      shouldIgnoreJid: (jid) => Boolean(b.isJidGroup(jid) || b.isJidBroadcast(jid) || b.isJidNewsletter(jid)),
    });
    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", (u) => this.conexao(sock, u).catch((e) => this.registrar.error(`WhatsApp: ${e.message}`)));
    sock.ev.on("messages.upsert", ({ messages, type }) => {
      for (const m of messages) this.chegou(sock, m, type).catch((e) => this.registrar.error(`Mensagem não lida: ${e.message}`));
    });
  }

  async conexao(sock, { connection, lastDisconnect, qr }) {
    if (sock !== this.sock) return;
    if (qr) this.mudar({ situacao: "aguardando-qr", qr: await QRCode.toDataURL(qr, { margin: 1, width: 320 }) });
    if (connection === "open") {
      this.tentativas = 0;
      this.mudar({ conectado: true, situacao: "conectado", qr: null, numero: String(sock.user?.id || "").split(/[:@]/)[0] });
    }
    if (connection === "close") {
      const codigo = lastDisconnect?.error?.output?.statusCode;
      if (!this.ligado) return;
      if (codigo === this.b.DisconnectReason.loggedOut) {
        // desconectaram pelo celular: a sessão não vale mais, precisa de um QR novo
        fs.rmSync(this.pasta, { recursive: true, force: true });
        this.mudar({ conectado: false, situacao: "desconectado pelo celular", numero: null });
      } else {
        this.mudar({ conectado: false, situacao: "reconectando", qr: null });
      }
      this.tentativas += 1;
      this.espera = setTimeout(() => this.iniciar().catch((e) => this.registrar.error(`WhatsApp: ${e.message}`)), Math.min(60000, 1500 * 2 ** Math.min(this.tentativas, 6)));
    }
  }

  async chegou(sock, m, tipoLote) {
    const { b } = this;
    const id = m.key.remoteJid;
    if (!id || !(b.isPnUser(id) || b.isLidUser(id))) return;
    if (m.key.fromMe && this.enviadas.delete(m.key.id)) return;          // foi o próprio robô
    const conteudo = lerConteudo(b.normalizeMessageContent(m.message));
    if (!conteudo) return;
    const idade = Date.now() / 1000 - Number(m.messageTimestamp || 0);
    const comNumero = [id, m.key.remoteJidAlt].find((j) => j && b.isPnUser(j));
    const base = { id, canal: "qrcode", telefone: comNumero ? comNumero.split(/[:@]/)[0] : "", externoId: m.key.id };
    if (m.key.fromMe) {
      if (idade < ATRASADA) this.aoResponderPorFora({ ...base, texto: conteudo.texto || "🎤 Áudio" });
      return;
    }
    if (tipoLote !== "notify" && idade > 24 * 3600) return;               // histórico antigo
    await this.aoReceber({
      ...base, ...conteudo, nome: m.pushName || "", atrasada: idade > ATRASADA,
      audio: () => b.downloadMediaMessage(m, "buffer", {}, { logger: pino({ level: "silent" }), reuploadRequest: sock.updateMediaMessage }),
    });
  }

  async enviar(conversa, texto) {
    if (!this.situacao.conectado) throw new Error("O WhatsApp está desconectado.");
    const messageId = this.b.generateMessageIDV2(this.sock.user?.id);
    this.enviadas.add(messageId);
    if (this.enviadas.size > 500) this.enviadas.delete(this.enviadas.values().next().value);
    await this.sock.sendMessage(conversa.id, { text: texto }, { messageId });
    return messageId;
  }

  estado() { return this.situacao; }

  async parar({ esquecer = false } = {}) {
    this.ligado = false;
    clearTimeout(this.espera);
    const { sock } = this;
    this.sock = null;
    if (esquecer && sock && this.situacao.conectado) await sock.logout().catch(() => {});
    else if (sock) sock.end(undefined);
    if (esquecer) fs.rmSync(this.pasta, { recursive: true, force: true });
    this.mudar({ conectado: false, situacao: "desligado", qr: null, numero: null });
  }
}

module.exports = { CanalQrCode, lerConteudo };
