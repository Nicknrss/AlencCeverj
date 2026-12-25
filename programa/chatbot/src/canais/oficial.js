// WhatsApp pela API oficial da Meta (Cloud API). As mensagens chegam no endereço público /webhook.
"use strict";

const crypto = require("node:crypto");

class CanalOficial {
  constructor({ token, idTelefone, segredoApp, verificacao, versao = "v25.0", aoReceber, aoResponderPorFora, aoMudar = () => {}, registrar = console, buscar = fetch }) {
    Object.assign(this, { token, idTelefone, segredoApp, verificacao, versao, aoReceber, aoResponderPorFora, aoMudar, registrar, buscar });
    this.erro = null;
  }

  faltando() {
    return Object.entries({ META_TOKEN: this.token, META_ID_TELEFONE: this.idTelefone, META_SEGREDO_APP: this.segredoApp, META_VERIFICACAO: this.verificacao })
      .filter(([, v]) => !v).map(([k]) => k);
  }

  async iniciar() { this.aoMudar(); }
  async parar() {}

  estado() {
    const faltando = this.faltando();
    const situacao = faltando.length ? `falta preencher no .env: ${faltando.join(", ")}` : this.erro || "pronto";
    return { conectado: !faltando.length && !this.erro, situacao, qr: null, numero: null };
  }

  async chamar(caminho, corpo) {
    const url = caminho.startsWith("https://") ? caminho : `https://graph.facebook.com/${this.versao}/${caminho}`;
    const resposta = await this.buscar(url, {
      method: corpo ? "POST" : "GET",
      headers: { Authorization: `Bearer ${this.token}`, ...(corpo ? { "Content-Type": "application/json" } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(30000),
    });
    if (resposta.ok) return resposta;
    const { error = {} } = await resposta.json().catch(() => ({}));
    if (error.code === 131047) throw new Error("Passaram mais de 24 horas da última mensagem do cliente: a Meta só deixa responder quando ele escrever de novo.");
    if (error.code === 190) { this.erro = "o token da Meta venceu ou é inválido"; this.aoMudar(); }
    throw new Error(`A Meta recusou (${resposta.status}): ${error.message || "sem detalhes"}`);
  }

  async enviar(conversa, texto) {
    const faltando = this.faltando();
    if (faltando.length) throw new Error(`Falta preencher no .env: ${faltando.join(", ")}`);
    const r = await this.chamar(`${this.idTelefone}/messages`, {
      messaging_product: "whatsapp", recipient_type: "individual", to: conversa.id.replace(/^oficial:/, ""), type: "text", text: { body: texto },
    });
    this.erro = null;
    return (await r.json()).messages?.[0]?.id || null;
  }

  // O endereço que a Meta informa para baixar o áudio só recebe o token se for mesmo da Meta.
  async baixarMidia(id) {
    const { url } = await (await this.chamar(encodeURIComponent(id))).json();
    const { protocol, hostname } = new URL(url);
    if (protocol !== "https:" || !/(^|\.)(facebook\.com|fbcdn\.net|fbsbx\.com|whatsapp\.net)$/.test(hostname)) throw new Error("endereço de mídia inesperado");
    return Buffer.from(await (await this.chamar(url)).arrayBuffer());
  }

  // ---------- webhook ----------

  verificar(parametros) {
    const certo = this.verificacao && parametros.get("hub.mode") === "subscribe" && parametros.get("hub.verify_token") === this.verificacao;
    return certo ? parametros.get("hub.challenge") || "" : null;
  }

  assinaturaValida(bruto, cabecalho) {
    if (!this.segredoApp) return false;
    const esperada = Buffer.from(`sha256=${crypto.createHmac("sha256", this.segredoApp).update(bruto).digest("hex")}`);
    const recebida = Buffer.from(String(cabecalho || ""));
    return recebida.length === esperada.length && crypto.timingSafeEqual(recebida, esperada);
  }

  async processar(corpo) {
    for (const { value = {}, field } of (corpo.entry || []).flatMap((e) => e.changes || [])) {
      if (value.metadata && value.metadata.phone_number_id !== this.idTelefone) continue;
      if (field === "messages") {
        for (const m of value.messages || []) {
          const numero = m.from || m.from_user_id;
          const contato = (value.contacts || []).find((c) => c.wa_id === m.from || c.user_id === m.from_user_id);
          if (numero) await this.umaMensagem(m, numero, contato);
        }
      }
      // respondido pelo aplicativo do celular (número usado no app e na API ao mesmo tempo)
      if (field === "smb_message_echoes") {
        for (const m of value.message_echoes || []) {
          const numero = m.to || m.to_user_id;
          if (numero && !["revoke", "edit"].includes(m.type)) this.aoResponderPorFora({ id: `oficial:${numero}`, canal: "oficial", telefone: m.to || "", externoId: m.id, texto: m.text?.body || `(${m.type})` });
        }
      }
    }
  }

  umaMensagem(m, numero, contato) {
    const base = {
      id: `oficial:${numero}`, canal: "oficial", nome: contato?.profile?.name || "", telefone: m.from || "", externoId: m.id,
      atrasada: Date.now() / 1000 - Number(m.timestamp) > 1800,
    };
    const texto = m.text?.body || m.button?.text || m.interactive?.button_reply?.title || m.interactive?.list_reply?.title;
    if (texto) return this.aoReceber({ ...base, tipo: "texto", texto });
    if (m.type === "audio") return this.aoReceber({ ...base, tipo: "audio", audio: () => this.baixarMidia(m.audio.id) });
    const nomes = { image: "Foto", video: "Vídeo", document: "Documento", location: "Localização", contacts: "Contato" };
    if (!nomes[m.type]) return undefined;
    return this.aoReceber({ ...base, tipo: "outro", texto: [nomes[m.type], m[m.type]?.caption].filter(Boolean).join(": ") });
  }
}

module.exports = { CanalOficial };
