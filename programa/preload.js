// Ponte entre a tela e o programa. A tela NÃO tem acesso ao computador:
// ela só pode pedir exatamente estas coisas (contextIsolation + sandbox).

"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const pedir = (canal) => (...argumentos) => ipcRenderer.invoke(canal, ...argumentos);
const ouvir = (canal) => (funcao) => ipcRenderer.on(canal, (_evento, dados) => funcao(dados));

contextBridge.exposeInMainWorld("loja", {
  // catálogo
  obterCatalogo: pedir("catalogo:obter"),
  conferirAgora: pedir("catalogo:conferir"),
  aoMudarCatalogo: ouvir("catalogo:mudou"),

  // alterações de produtos (com código + senha)
  salvarAlteracoes: pedir("produtos:salvarAlteracoes"),

  // funcionários e descontos
  estadoAdmin: pedir("admin:estado"),
  criarProprietario: pedir("admin:criarProprietario"),
  entrar: pedir("admin:entrar"),
  sair: pedir("admin:sair"),
  listarUsuarios: pedir("admin:listar"),
  dadosParaCadastro: pedir("admin:dadosParaCadastro"),
  salvarUsuario: pedir("admin:salvarUsuario"),
  removerUsuario: pedir("admin:removerUsuario"),
  autorizarDesconto: pedir("descontos:autorizar"),

  // operador do caixa
  operadorAtual: pedir("operador:estado"),
  entrarOperador: pedir("operador:entrar"),
  sairOperador: pedir("operador:sair"),

  // orçamentos e televendas
  listarOrcamentos: pedir("orcamentos:listar"),
  criarOrcamento: pedir("orcamentos:criar"),
  mudarSituacao: pedir("orcamentos:situacao"),
  apagarOrcamentos: pedir("orcamentos:apagar"),
  abrirPdf: pedir("orcamentos:pdf"),
  imprimir: pedir("orcamentos:imprimir"),

  // robô do WhatsApp
  pedidosDoRobo: pedir("robo:pedidos"),
  roboRecebido: pedir("robo:recebido"),
  salvarRobo: pedir("robo:salvar"),

  // configurações
  obterPreferencias: pedir("preferencias:obter"),
  salvarPreferencias: pedir("preferencias:salvar"),
  salvarPix: pedir("pix:salvar"),
  listarImpressoras: pedir("impressao:impressoras"),
  imprimirTeste: pedir("impressao:teste"),
  definirToken: pedir("github:definirToken"),
  removerToken: pedir("github:removerToken"),
  testarGithub: pedir("github:testar"),
  abrirPastaPdfs: pedir("sistema:abrirPastaPdfs"),

  // atualização do programa
  estadoAtualizacao: pedir("atualizacao:estado"),
  procurarAtualizacao: pedir("atualizacao:procurar"),
  instalarAtualizacao: pedir("atualizacao:instalar"),
  aoMudarAtualizacao: ouvir("atualizacao:mudou"),
});
