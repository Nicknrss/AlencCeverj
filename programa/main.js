// Programa de orçamentos (Electron).
// Este arquivo abre a janela, mantém o catálogo atualizado com o GitHub (sincronizacao.js)
// e salva os orçamentos e PDFs no computador (orcamentos.js).

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow, ipcMain, shell } = require("electron");
const { Sincronizacao } = require("./sincronizacao.js");
const { Orcamentos, paginaDoOrcamento } = require("./orcamentos.js");

const configuracao = JSON.parse(fs.readFileSync(path.join(__dirname, "configuracao.json"), "utf8"));
const URL_BASE = process.env.ALENC_URL_BASE
  || `https://raw.githubusercontent.com/${configuracao.repositorio}/${configuracao.ramo}/data`;
const URL_HISTORICO_PRECOS =
  `https://github.com/${configuracao.repositorio}/commits/${configuracao.ramo}/data/produtos_e_precos.json`;

let janela = null;
let sincronizacao = null;
let orcamentos = null;

// Só uma janela do programa aberta de cada vez.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!janela) return;
    if (janela.isMinimized()) janela.restore();
    janela.focus();
  });
  app.whenReady().then(iniciar);
}

function iniciar() {
  const pastaDoPrograma = app.getPath("userData");
  orcamentos = new Orcamentos(path.join(pastaDoPrograma, "orcamentos.json"));
  sincronizacao = new Sincronizacao({
    urlBase: URL_BASE,
    pastaCopia: path.join(pastaDoPrograma, "catalogo"),
    // catálogo que vai junto no instalador (para a 1ª vez sem internet)
    pastaEmbutida: app.isPackaged ? path.join(process.resourcesPath, "data") : path.join(__dirname, "..", "data"),
    aoMudar: (estado, catalogoMudou) => {
      if (!janela || janela.isDestroyed()) return;
      janela.webContents.send("catalogo:mudou", { estado, dados: catalogoMudou ? sincronizacao.dados : null });
    },
  });

  registrarPontes();
  criarJanela();
  sincronizacao.iniciar(Math.max(1, Number(configuracao.conferirACadaMinutos) || 2) * 60 * 1000);
}

function criarJanela() {
  janela = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 600,
    title: "Orçamentos",
    icon: path.join(__dirname, "tela", "icones", "icone-512.png"),
    autoHideMenuBar: true,
    backgroundColor: "#f4f5f7",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  janela.loadFile(path.join(__dirname, "tela", "index.html"));

  // A janela nunca navega para fora do programa; links do GitHub abrem no navegador.
  janela.webContents.on("will-navigate", (evento) => evento.preventDefault());
  janela.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://github.com/")) shell.openExternal(url);
    return { action: "deny" };
  });
  // Voltou para o programa: confere o GitHub na hora.
  janela.on("focus", () => sincronizacao.conferir());
  janela.on("closed", () => { janela = null; });
}

// ---------- o que a tela pode pedir (ver preload.js) ----------

function registrarPontes() {
  ipcMain.handle("catalogo:obter", () => ({ estado: sincronizacao.resumo(), dados: sincronizacao.dados }));
  ipcMain.handle("catalogo:conferir", () => sincronizacao.conferir());
  ipcMain.handle("catalogo:historico", () => shell.openExternal(URL_HISTORICO_PRECOS));

  ipcMain.handle("orcamentos:listar", () => orcamentos.listar().reverse());
  ipcMain.handle("orcamentos:criar", (_evento, pedido) => {
    if (!sincronizacao.dados) throw new Error("O catálogo ainda não foi carregado.");
    return orcamentos.criar(pedido, sincronizacao.dados);
  });
  ipcMain.handle("orcamentos:pdf", async (_evento, id) => {
    const orcamento = orcamentos.buscar(Number(id));
    if (!orcamento) throw new Error(`Orçamento nº ${id} não encontrado.`);
    const arquivo = await salvarPdf(orcamento);
    const erro = await shell.openPath(arquivo);
    if (erro) throw new Error(`PDF salvo em ${arquivo}, mas não consegui abrir: ${erro}`);
    return arquivo;
  });
  ipcMain.handle("orcamentos:imprimir", async (_evento, id) => {
    const orcamento = orcamentos.buscar(Number(id));
    if (!orcamento) throw new Error(`Orçamento nº ${id} não encontrado.`);
    return imprimir(orcamento);
  });
}

// ---------- PDF e impressão: a página do orçamento é montada numa janela escondida ----------

async function paginaEscondida(orcamento) {
  const escondida = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  const html = paginaDoOrcamento(orcamento, configuracao.nomeLoja);
  await escondida.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  return escondida;
}

async function salvarPdf(orcamento) {
  const escondida = await paginaEscondida(orcamento);
  try {
    const pdf = await escondida.webContents.printToPDF({ pageSize: "A4", printBackground: true });
    const pasta = path.join(app.getPath("documents"), "Orçamentos");
    fs.mkdirSync(pasta, { recursive: true });
    const arquivo = path.join(pasta, `Orcamento-${String(orcamento.id).padStart(4, "0")}.pdf`);
    fs.writeFileSync(arquivo, pdf);
    return arquivo;
  } finally {
    escondida.destroy();
  }
}

async function imprimir(orcamento) {
  const escondida = await paginaEscondida(orcamento);
  return new Promise((resolver, rejeitar) => {
    escondida.webContents.print({ printBackground: true }, (ok, motivo) => {
      escondida.destroy();
      if (ok || motivo === "cancelled") resolver(ok);
      else rejeitar(new Error(`Não consegui imprimir: ${motivo}`));
    });
  });
}

app.on("window-all-closed", () => {
  if (sincronizacao) sincronizacao.parar();
  app.quit();
});
