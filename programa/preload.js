// Ponte entre a tela e o programa. A tela NÃO tem acesso ao computador:
// ela só pode pedir exatamente estas coisas (contextIsolation + sandbox).

"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("loja", {
  obterCatalogo: () => ipcRenderer.invoke("catalogo:obter"),
  conferirAgora: () => ipcRenderer.invoke("catalogo:conferir"),
  abrirHistoricoDePrecos: () => ipcRenderer.invoke("catalogo:historico"),
  aoMudarCatalogo: (funcao) => ipcRenderer.on("catalogo:mudou", (_evento, dados) => funcao(dados)),

  listarOrcamentos: () => ipcRenderer.invoke("orcamentos:listar"),
  criarOrcamento: (pedido) => ipcRenderer.invoke("orcamentos:criar", pedido),
  abrirPdf: (id) => ipcRenderer.invoke("orcamentos:pdf", id),
  imprimir: (id) => ipcRenderer.invoke("orcamentos:imprimir", id),
});
