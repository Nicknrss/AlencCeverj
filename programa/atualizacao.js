// Atualização automática do PROGRAMA (não dos preços: preços são a sincronizacao.js).
//
// Ao abrir o programa (e a cada 6 horas, e no botão "Procurar agora" em Configurações),
// procura um Release mais novo no GitHub. Se achar, baixa sozinho em segundo plano e avisa:
// "Versão X pronta — Reiniciar e atualizar". Se a pessoa não reiniciar, instala ao fechar o programa.
//
// Usa o electron-updater, que lê o arquivo latest.yml anexado ao Release
// (o workflow .github/workflows/gerar-exe.yml anexa esse arquivo junto com o .exe).
// Só funciona no programa INSTALADO (no "npm start" ele avisa que está em modo de desenvolvimento).

"use strict";

const SEIS_HORAS = 6 * 60 * 60 * 1000;

class Atualizacao {
  constructor({ app, aoMudar }) {
    this.app = app;
    this.aoMudar = aoMudar || (() => {});
    this.estado = { situacao: "parado", versaoAtual: app.getVersion(), versaoNova: null, progresso: 0, mensagem: "", conferidoEm: null };
    this.atualizador = null;
  }

  mudar(mudancas) {
    this.estado = { ...this.estado, ...mudancas };
    this.aoMudar(this.estado);
  }

  iniciar() {
    if (!this.app.isPackaged) {
      this.mudar({ situacao: "desenvolvimento", mensagem: "A atualização automática só funciona no programa instalado." });
      return;
    }
    // carregado só no programa instalado
    const { autoUpdater } = require("electron-updater");
    this.atualizador = autoUpdater;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    // versão beta (ex.: 1.0.1-beta) também recebe outras betas
    autoUpdater.allowPrerelease = this.estado.versaoAtual.includes("-");

    autoUpdater.on("checking-for-update", () => this.mudar({ situacao: "procurando", mensagem: "Procurando versão nova no GitHub…" }));
    autoUpdater.on("update-not-available", () => this.mudar({
      situacao: "em-dia", mensagem: "Você está com a versão mais nova.", conferidoEm: new Date().toISOString(),
    }));
    autoUpdater.on("update-available", (info) => this.mudar({
      situacao: "baixando", versaoNova: info.version, progresso: 0, mensagem: `Baixando a versão ${info.version}…`,
    }));
    autoUpdater.on("download-progress", (p) => this.mudar({ progresso: Math.round(p.percent) }));
    autoUpdater.on("update-downloaded", (info) => this.mudar({
      situacao: "pronta", versaoNova: info.version, progresso: 100, conferidoEm: new Date().toISOString(),
      mensagem: `A versão ${info.version} está pronta. Reinicie para atualizar (ou ela instala quando o programa fechar).`,
    }));
    autoUpdater.on("error", (erro) => {
      const texto = String((erro && erro.message) || erro).split("\n")[0];
      if (/No published versions/i.test(texto)) {
        this.mudar({ situacao: "em-dia", conferidoEm: new Date().toISOString(), mensagem: "Ainda não há nenhuma versão publicada nos Releases do GitHub." });
        return;
      }
      const semInternet = /ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::ERR_/i.test(texto);
      this.mudar({
        situacao: "erro", conferidoEm: new Date().toISOString(),
        mensagem: semInternet ? "Sem internet para procurar versão nova. Tento de novo depois." : `Não consegui procurar atualização (${texto}).`,
      });
    });

    this.procurar();
    setInterval(() => this.procurar(), SEIS_HORAS);
  }

  procurar() {
    if (!this.atualizador) return this.estado;
    if (["procurando", "baixando", "pronta"].includes(this.estado.situacao)) return this.estado;
    this.atualizador.checkForUpdates().catch(() => { /* o evento "error" já avisa */ });
    return this.estado;
  }

  instalar() {
    if (this.atualizador && this.estado.situacao === "pronta") this.atualizador.quitAndInstall(false, true);
  }
}

module.exports = { Atualizacao };
