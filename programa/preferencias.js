// Preferências deste computador (aba Configurações): tema, nome da loja no PDF,
// de quantos em quantos minutos conferir o GitHub e o token do GitHub (para cadastrar produtos).
//
// O token é guardado CRIPTOGRAFADO pelo próprio Windows (safeStorage do Electron = DPAPI):
// só este usuário, neste computador, consegue ler.

"use strict";

const fs = require("node:fs");
const path = require("node:path");

const { limparEndereco } = require("./robo.js");

const TEMAS = ["sistema", "claro", "escuro"];

class Preferencias {
  // cripto: { disponivel(), cifrar(texto) → Buffer, decifrar(Buffer) → texto } (safeStorage no programa)
  constructor(arquivo, padroes, cripto) {
    this.arquivo = arquivo;
    this.padroes = padroes;
    this.cripto = cripto;
  }

  ler() {
    try {
      return JSON.parse(fs.readFileSync(this.arquivo, "utf8"));
    } catch {
      return {};
    }
  }

  gravar(dados) {
    fs.mkdirSync(path.dirname(this.arquivo), { recursive: true });
    fs.writeFileSync(`${this.arquivo}.tmp`, `${JSON.stringify(dados, null, 2)}\n`, "utf8");
    fs.renameSync(`${this.arquivo}.tmp`, this.arquivo);
  }

  obter() {
    const salvas = this.ler();
    return {
      tema: TEMAS.includes(salvas.tema) ? salvas.tema : "sistema",
      nomeLoja: typeof salvas.nomeLoja === "string" ? salvas.nomeLoja : this.padroes.nomeLoja,
      intervaloMinutos: Number.isInteger(salvas.intervaloMinutos) ? salvas.intervaloMinutos : this.padroes.intervaloMinutos,
      tokenConfigurado: Boolean(salvas.token),
      nuvemConfigurada: Boolean(salvas.tokenDados),
      // impressão: impressora térmica do cupom ("" = sem térmica: imprime o PDF na impressora comum)
      impressoraCupom: typeof salvas.impressoraCupom === "string" ? salvas.impressoraCupom : "",
      imprimirAoGerar: salvas.imprimirAoGerar !== false,
      pix: {
        chave: (salvas.pix && salvas.pix.chave) || "",
        nome: (salvas.pix && salvas.pix.nome) || "",
        cidade: (salvas.pix && salvas.pix.cidade) || "",
      },
      // robô do WhatsApp: a chave não vai para a tela, só se existe
      robo: { endereco: (salvas.robo && salvas.robo.endereco) || "", chaveConfigurada: Boolean(salvas.robo) },
      chatbotAqui: salvas.chatbotAqui === true,
    };
  }

  // Dados do Pix (só o proprietário muda; quem chama confere).
  salvarPix({ chave, nome, cidade }) {
    const limpo = { chave: String(chave || "").trim(), nome: String(nome || "").trim(), cidade: String(cidade || "").trim() };
    if (limpo.chave && (!limpo.nome || !limpo.cidade)) throw new Error("Com chave Pix, preencha também o nome de quem recebe e a cidade.");
    if (limpo.chave.length > 77) throw new Error("Chave Pix grande demais.");
    const dados = this.ler();
    dados.pix = limpo;
    this.gravar(dados);
    return this.obter();
  }

  salvar(mudancas) {
    const dados = this.ler();
    if ("tema" in mudancas) {
      if (!TEMAS.includes(mudancas.tema)) throw new Error("Tema inválido.");
      dados.tema = mudancas.tema;
    }
    if ("nomeLoja" in mudancas) dados.nomeLoja = String(mudancas.nomeLoja || "").trim().slice(0, 80);
    if ("intervaloMinutos" in mudancas) {
      const minutos = Number(mudancas.intervaloMinutos);
      if (!Number.isInteger(minutos) || minutos < 1 || minutos > 60) throw new Error("O intervalo precisa ser de 1 a 60 minutos.");
      dados.intervaloMinutos = minutos;
    }
    if ("impressoraCupom" in mudancas) dados.impressoraCupom = String(mudancas.impressoraCupom || "").slice(0, 200);
    if ("imprimirAoGerar" in mudancas) dados.imprimirAoGerar = Boolean(mudancas.imprimirAoGerar);
    this.gravar(dados);
    return this.obter();
  }

  // ---------- robô do WhatsApp ----------

  // Endereço vazio desliga. Chave vazia mantém a que já estava. (Só o proprietário; quem chama confere.)
  salvarRobo({ endereco, chave }) {
    const dados = this.ler();
    if (!String(endereco || "").trim()) {
      delete dados.robo;
    } else {
      const novo = { endereco: limparEndereco(endereco), chave: dados.robo && dados.robo.chave };
      const limpa = String(chave || "").trim();
      if (limpa) {
        if (!this.cripto.disponivel()) throw new Error("O Windows não liberou a criptografia para guardar a chave.");
        novo.chave = this.cripto.cifrar(limpa).toString("base64");
      }
      if (!novo.chave) throw new Error("Cole a chave que aparece em Ajustes, no painel do robô.");
      dados.robo = novo;
    }
    this.gravar(dados);
    return this.obter();
  }

  // o chatbot roda neste computador? (só o proprietário muda; quem chama confere)
  salvarChatbotAqui(ligado) {
    const dados = this.ler();
    dados.chatbotAqui = ligado;
    this.gravar(dados);
  }

  chatbotAqui() { return this.ler().chatbotAqui === true; }

  robo() {
    const { robo } = this.ler();
    if (!robo) return null;
    try {
      return { endereco: robo.endereco, chave: this.cripto.decifrar(Buffer.from(robo.chave, "base64")) };
    } catch {
      return null;   // chave de outro usuário/computador: precisa configurar de novo
    }
  }

  // ---------- token do GitHub ----------

  // campo: "token" (catálogo) ou "tokenDados" (funcionários e relatórios, nuvem.js)
  definirToken(token, campo = "token") {
    const limpo = String(token || "").trim();
    if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(limpo)) {
      throw new Error('Isso não parece um token do GitHub (começa com "github_pat_" ou "ghp_").');
    }
    if (!this.cripto.disponivel()) throw new Error("O Windows não liberou a criptografia para guardar o token.");
    const dados = this.ler();
    dados[campo] = this.cripto.cifrar(limpo).toString("base64");
    this.gravar(dados);
  }

  removerToken(campo = "token") {
    const dados = this.ler();
    delete dados[campo];
    this.gravar(dados);
  }

  token(campo = "token") {
    const { [campo]: token } = this.ler();
    if (!token) return null;
    try {
      return this.cripto.decifrar(Buffer.from(token, "base64"));
    } catch {
      return null;   // token de outro usuário/computador: precisa configurar de novo
    }
  }
}

module.exports = { Preferencias, TEMAS };
