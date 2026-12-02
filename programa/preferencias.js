// Preferências deste computador (aba Configurações): tema, nome da loja no PDF,
// de quantos em quantos minutos conferir o GitHub e o token do GitHub (para cadastrar produtos).
//
// O token é guardado CRIPTOGRAFADO pelo próprio Windows (safeStorage do Electron = DPAPI):
// só este usuário, neste computador, consegue ler.

"use strict";

const fs = require("node:fs");
const path = require("node:path");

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
      // impressão: impressora térmica do cupom ("" = sem térmica: imprime o PDF na impressora comum)
      impressoraCupom: typeof salvas.impressoraCupom === "string" ? salvas.impressoraCupom : "",
      imprimirAoGerar: salvas.imprimirAoGerar !== false,
      pix: {
        chave: (salvas.pix && salvas.pix.chave) || "",
        nome: (salvas.pix && salvas.pix.nome) || "",
        cidade: (salvas.pix && salvas.pix.cidade) || "",
      },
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

  // ---------- token do GitHub ----------

  definirToken(token) {
    const limpo = String(token || "").trim();
    if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(limpo)) {
      throw new Error('Isso não parece um token do GitHub (começa com "github_pat_" ou "ghp_").');
    }
    if (!this.cripto.disponivel()) throw new Error("O Windows não liberou a criptografia para guardar o token.");
    const dados = this.ler();
    dados.token = this.cripto.cifrar(limpo).toString("base64");
    this.gravar(dados);
  }

  removerToken() {
    const dados = this.ler();
    delete dados.token;
    this.gravar(dados);
  }

  token() {
    const { token } = this.ler();
    if (!token) return null;
    try {
      return this.cripto.decifrar(Buffer.from(token, "base64"));
    } catch {
      return null;   // token de outro usuário/computador: precisa configurar de novo
    }
  }
}

module.exports = { Preferencias, TEMAS };
