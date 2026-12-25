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

  // tela inicial e quem atende
  entrarNaTela: pedir("acesso:entrar"),
  mudarDeLugar: pedir("acesso:mudar"),
  voltarAoInicio: pedir("acesso:inicio"),
  sairDaPessoa: pedir("acesso:sair"),
  entrarComoDono: pedir("acesso:dono"),
  pedidosDoDia: pedir("relatorio:dia"),
  diasFechados: pedir("relatorio:dias"),
  imprimirPedidosDoDia: pedir("relatorio:imprimir"),
  abrirNotaDoDia: pedir("relatorio:pdf"),
  abrirNota: pedir("nota:pdf"),
  entrarComoVendedor: pedir("atendente:entrar"),

  // abas Caixa e Galpão
  separarNoGalpao: pedir("galpao:separar"),
  imprimirDoGalpao: pedir("galpao:imprimir"),
  trocarCaixa: pedir("caixa:trocar"),
  abrirCaixa: pedir("caixa:abrir"),
  imprimirAbertura: pedir("caixa:abertura"),
  situacaoDoCaixa: pedir("caixa:situacao"),
  movimentarCaixa: pedir("caixa:movimentar"),
  fecharCaixa: pedir("caixa:fechar"),
  listarFechamentos: pedir("fechamentos:listar"),
  obterFechamento: pedir("fechamentos:ler"),
  imprimirFechamento: pedir("fechamentos:imprimir"),
  filaDoCaixa: pedir("caixa:listar"),
  receberNoCaixa: pedir("caixa:receber"),
  tirarDoCaixa: pedir("caixa:tirar"),
  imprimirDoCaixa: pedir("caixa:imprimir"),

  // orçamentos e televendas
  listarOrcamentos: pedir("orcamentos:listar"),
  criarOrcamento: pedir("orcamentos:criar"),
  meusOrcamentos: pedir("orcamentos:meus"),
  corrigirOrcamento: pedir("orcamentos:corrigir"),
  mudarSituacao: pedir("orcamentos:situacao"),
  apagarOrcamentos: pedir("orcamentos:apagar"),
  abrirPdf: pedir("orcamentos:pdf"),
  imprimir: pedir("orcamentos:imprimir"),

  // aba Estoque (só a chefia)
  listarEstoque: pedir("estoque:listar"),
  movimentosDoEstoque: pedir("estoque:movimentos"),
  movimentarEstoque: pedir("estoque:movimentar"),
  minimoDoEstoque: pedir("estoque:minimo"),

  // robô do WhatsApp
  pedidosDoRobo: pedir("robo:pedidos"),
  roboRecebido: pedir("robo:recebido"),
  salvarRobo: pedir("robo:salvar"),
  ligarNuvem: pedir("nuvem:ligar"),
  desligarNuvem: pedir("nuvem:desligar"),
  assumirRelatorios: pedir("nuvem:assumir"),

  // aba Chatbot
  estadoChatbot: pedir("chatbot:estado"),
  areaChatbot: pedir("chatbot:area"),
  tentarChatbot: pedir("chatbot:tentar"),
  rodarChatbotAqui: pedir("chatbot:aqui"),
  aoMudarChatbot: ouvir("chatbot:mudou"),

  // telefones que usam o programa
  telefones: pedir("telefones:estado"),
  removerTelefone: pedir("telefones:remover"),
  trocarConvite: pedir("telefones:trocar"),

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
