// Programa de orçamentos (Electron) — o "cérebro" que roda por trás da janela.
//
//   sincronizacao.js  → mantém produtos e preços iguais ao GitHub (sem API), com cópia local
//   github.js         → envia as alterações de produtos para o GitHub (API + token)
//   seguranca.js      → funcionários (código + cargo; senha para a chefia) e descontos
//   orcamentos.js     → orçamentos e pedidos de televendas salvos no computador + página do PDF
//   cupom.js / pix.js → cupom da impressora térmica (nota do cliente e comanda de entrega) com Pix
//   impressao.js      → manda o cupom direto para a impressora térmica
//   robo.js           → busca os pedidos aprovados no robô do WhatsApp (Televendas)
//   caixa.js          → abas Caixa e Galpão: fila dos orçamentos dos vendedores e do chatbot
//   fechamento.js     → fechamento do caixa e relatório do dia
//   chatbot.js        → aba Chatbot: liga o robô neste computador ou abre o de outro
//   preferencias.js   → tema, loja, intervalo, impressora, Pix e token (Configurações)
//   atualizacao.js    → procura versão nova do programa no GitHub ao abrir
//
// A tela (pasta tela/) só conversa com este arquivo pelo preload.js.

"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, safeStorage, shell, Tray, WebContentsView } = require("electron");
const QRCode = require("qrcode");
const { Sincronizacao } = require("./sincronizacao.js");
const { EscritaGithub } = require("./github.js");
const { Seguranca, noLugar, CHEFIA } = require("./seguranca.js");
const { Orcamentos, paginaDoOrcamento, versaoDe } = require("./orcamentos.js");
const { Preferencias } = require("./preferencias.js");
const { Atualizacao } = require("./atualizacao.js");
const cupom = require("./cupom.js");
const { pixDoOrcamento, montarPix } = require("./pix.js");
const { enviarRaw } = require("./impressao.js");
const { RoboWhatsapp } = require("./robo.js");
const { Chatbot } = require("./chatbot.js");
const { Caixa } = require("./caixa.js");
const { LivroCaixa, relatorioDoDia } = require("./fechamento.js");

const configuracao = JSON.parse(fs.readFileSync(path.join(__dirname, "configuracao.json"), "utf8"));
const REPOSITORIO = configuracao.repositorio;
const RAMO = configuracao.ramo;
const URL_REPOSITORIO = `https://github.com/${REPOSITORIO}`;
// ALENC_URL_GIT / ALENC_URL_RAW: só para testes com um "GitHub de mentira"
const URL_GIT = process.env.ALENC_URL_GIT || `${URL_REPOSITORIO}.git`;
const URL_RAW = process.env.ALENC_URL_RAW || `https://raw.githubusercontent.com/${REPOSITORIO}`;
const TEMA_ELECTRON = { sistema: "system", claro: "light", escuro: "dark" };

let janela = null;
let sincronizacao;
let orcamentos;
let seguranca;
let preferencias;
let escrita;
let atualizacao;
let robo;
let chatbot;
let caixa;
let livro;
let painel = null;          // área da janela onde aparece o painel do chatbot
let painelFalhou = "";
let esperandoNoChatbot = 0;
let bandeja = null;
let saindo = false;

const NOME = "Alencar Central";
const ICONE = path.join(__dirname, "tela", "icones", "icone-512.png");
const ESCONDIDO = "--escondido";     // ligou junto com o Windows: abre só perto do relógio

// O programa já se chamou "Orçamentos": os dados continuam na mesma pasta, para nenhum computador perder nada.
// ALENC_PASTA_DADOS: pasta separada para testar sem misturar com os dados de verdade.
app.setPath("userData", process.env.ALENC_PASTA_DADOS || path.join(app.getPath("appData"), "Orçamentos"));

// Só uma janela do programa aberta de cada vez.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => mostrarJanela());
  app.whenReady().then(iniciar);
}

function avisarTela(canal, dados) {
  if (janela && !janela.isDestroyed()) janela.webContents.send(canal, dados);
}

function iniciar() {
  const pasta = app.getPath("userData");
  preferencias = new Preferencias(
    path.join(pasta, "preferencias.json"),
    { nomeLoja: configuracao.nomeLoja, intervaloMinutos: configuracao.conferirACadaMinutos },
    {
      disponivel: () => safeStorage.isEncryptionAvailable(),
      cifrar: (texto) => safeStorage.encryptString(texto),
      decifrar: (buffer) => safeStorage.decryptString(buffer),
    },
  );
  nativeTheme.themeSource = TEMA_ELECTRON[preferencias.obter().tema];

  robo = new RoboWhatsapp({ obter: () => chatbot.ligacao() });
  chatbot = new Chatbot({
    pasta: path.join(pasta, "chatbot"),
    pastaAntiga: process.env.ALENC_PASTA_ZAP || path.join(app.getPath("appData"), "Zap Pedidos"),
    porta: Number(process.env.ALENC_PORTA_CHATBOT) || undefined,
    preferencias,
    aoMudar: () => atualizarPainel(),
  });
  orcamentos = new Orcamentos(path.join(pasta, "orcamentos.json"));
  caixa = new Caixa({ orcamentos, robo, dividida: () => chatbot.estado().modo !== null, computador: os.hostname() });
  livro = new LivroCaixa(path.join(pasta, "caixa"), os.hostname());
  setInterval(() => enviarFechamentos().catch(() => { /* tenta de novo */ }), 60000);
  setInterval(() => caixa.sincronizar().catch(() => { /* rede ou chatbot fora do ar: tenta de novo */ }), 20000);
  seguranca = new Seguranca(path.join(pasta, "seguranca.json"));
  escrita = new EscritaGithub({ repositorio: REPOSITORIO, ramo: RAMO, obterToken: () => preferencias.token() });
  sincronizacao = new Sincronizacao({
    urlGit: URL_GIT,
    urlRaw: URL_RAW,
    ramo: RAMO,
    pastaCopia: path.join(pasta, "catalogo"),
    // catálogo que vai junto no instalador (para a 1ª vez sem internet)
    pastaEmbutida: app.isPackaged ? path.join(process.resourcesPath, "data") : path.join(__dirname, "..", "data"),
    aoMudar: (estado, catalogoMudou) => avisarTela("catalogo:mudou", { estado, dados: catalogoMudou ? sincronizacao.dados : null }),
  });
  atualizacao = new Atualizacao({ app, aoMudar: (estado) => avisarTela("atualizacao:mudou", estado) });

  registrarPontes();
  criarJanela();
  sincronizacao.iniciar(preferencias.obter().intervaloMinutos * 60 * 1000);
  atualizacao.iniciar();
  if (preferencias.chatbotAqui()) { mostrarBandeja(); chatbot.ligar(); } else atualizarPainel();
}

function criarJanela() {
  janela = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1100,
    minHeight: 640,
    title: NOME,
    icon: ICONE,
    show: !(process.argv.includes(ESCONDIDO) && preferencias.chatbotAqui()),
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0f1115" : "#f5f6f8",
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
  // A tela avisa (beforeunload) quando há alterações de produtos não salvas: pergunta antes de fechar.
  janela.webContents.on("will-prevent-unload", (evento) => {
    const escolha = dialog.showMessageBoxSync(janela, {
      type: "warning",
      title: "Alterações não salvas",
      message: "Há alterações de produtos que ainda não foram salvas no GitHub.",
      detail: "Se fechar agora, elas serão perdidas.",
      buttons: ["Voltar e salvar", "Fechar sem salvar"],
      defaultId: 0,
      cancelId: 0,
    });
    if (escolha === 1) evento.preventDefault();   // preventDefault aqui = fecha mesmo assim
    else saindo = false;
  });
  // Com o chatbot neste computador, fechar a janela não desliga o atendimento: o programa fica perto do relógio.
  janela.on("close", (evento) => {
    if (saindo || !preferencias.chatbotAqui()) return;
    evento.preventDefault();
    janela.hide();
    avisarQueContinua();
  });
  // Voltou para o programa: confere o GitHub na hora.
  janela.on("focus", () => sincronizacao.conferir());
  janela.on("closed", () => { janela = null; painel = null; });
}

function mostrarJanela() {
  if (!janela) return;
  if (janela.isMinimized()) janela.restore();
  janela.show();
  janela.focus();
}

// ---------- aba Chatbot ----------

function estadoDoChatbot() {
  const estado = chatbot.estado();
  if (estado.situacao === "ligado" && painelFalhou) return { ...estado, situacao: "erro", mensagem: painelFalhou, esperando: 0 };
  return { ...estado, esperando: estado.situacao === "ligado" ? esperandoNoChatbot : 0 };
}

const avisarChatbot = () => avisarTela("chatbot:mudou", estadoDoChatbot());

function criarPainel() {
  // sessão só do chatbot: guarda o login dele entre uma abertura e outra, longe do resto do programa
  painel = new WebContentsView({ webPreferences: { partition: "persist:chatbot", sandbox: true, contextIsolation: true, nodeIntegration: false, autoplayPolicy: "no-user-gesture-required" } });
  painel.setVisible(false);
  janela.contentView.addChildView(painel);
  const { webContents } = painel;
  webContents.session.setPermissionRequestHandler((_w, permissao, responder) => responder(permissao === "clipboard-sanitized-write"));
  const paraFora = (url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); };
  webContents.setWindowOpenHandler(({ url }) => { paraFora(url); return { action: "deny" }; });
  webContents.on("will-navigate", (evento, url) => {
    if (new URL(url).origin === chatbot.endereco()) return;
    evento.preventDefault();
    paraFora(url);
  });
  // o painel põe no título quantos clientes e pedidos esperam: "(3) Pedidos · loja"
  webContents.on("page-title-updated", (_evento, titulo) => {
    esperandoNoChatbot = Number((titulo.match(/^\((\d+)\)/) || [])[1] || 0);
    avisarChatbot();
  });
  webContents.on("did-fail-load", (_evento, codigo, _descricao, _url, principal) => {
    if (!principal || codigo === -3) return;       // -3 = trocou de página no meio
    painelFalhou = "Confira se o computador do chatbot está ligado, com o programa aberto e na mesma rede.";
    avisarChatbot();
  });
}

// abre no painel o chatbot que vale agora (deste computador ou de outro)
function atualizarPainel() {
  if (!janela || janela.isDestroyed()) return;
  painelFalhou = "";
  esperandoNoChatbot = 0;
  const endereco = chatbot.endereco();
  if (endereco) {
    if (!painel) criarPainel();
    const codigo = chatbot.codigoInicial();
    painel.webContents.loadURL(codigo ? `${endereco}/#codigo=${codigo}` : endereco).catch(() => { /* did-fail-load já avisa */ });
  } else if (painel) {
    painel.setVisible(false);
    painel.webContents.loadURL("about:blank").catch(() => {});
  }
  avisarChatbot();
}

function posicionarPainel(area) {
  if (!painel) return;
  const visivel = Boolean(area) && temAba("chatbot") && estadoDoChatbot().situacao === "ligado";
  if (visivel) {
    const zoom = janela.webContents.getZoomFactor();
    painel.setBounds(Object.fromEntries(["x", "y", "width", "height"].map((k) => [k, Math.max(0, Math.round(Number(area[k]) * zoom) || 0)])));
  }
  painel.setVisible(visivel);
}

function mostrarBandeja() {
  if (bandeja) return;
  bandeja = new Tray(nativeImage.createFromPath(ICONE).resize({ width: 16, height: 16 }));
  bandeja.setToolTip(`${NOME}: chatbot ligado`);
  bandeja.on("click", mostrarJanela);
  const noInicio = { args: [ESCONDIDO] };
  bandeja.setContextMenu(Menu.buildFromTemplate([
    { label: "Abrir o programa", click: mostrarJanela },
    { label: "Ligar junto com o Windows", type: "checkbox", checked: app.getLoginItemSettings(noInicio).openAtLogin, enabled: app.isPackaged,
      click: (item) => app.setLoginItemSettings({ ...noInicio, openAtLogin: item.checked }) },
    { type: "separator" },
    { label: "Desligar o chatbot e sair", click: () => app.quit() },
  ]));
}

function esconderBandeja() {
  if (bandeja) bandeja.destroy();
  bandeja = null;
  if (app.isPackaged) app.setLoginItemSettings({ args: [ESCONDIDO], openAtLogin: false });
}

let avisouQueContinua = false;
function avisarQueContinua() {
  if (avisouQueContinua || !bandeja) return;
  avisouQueContinua = true;
  bandeja.displayBalloon({ title: NOME, content: "O chatbot continua atendendo. Para abrir ou desligar, use o ícone perto do relógio.", iconType: "info" });
}

// Quem entrou pela tela inicial (código + cargo). Fica até clicar em Sair, outra pessoa entrar ou fechar o programa.
let pessoa = null;
const conferidos = new Set();        // códigos que já entraram com a senha: só eles assinam orçamento. Esvazia ao sair.
const entrou = (quem) => { conferidos.add(quem.codigo); return quem; };
const temAba = (nome) => Boolean(pessoa) && pessoa.telas.includes(nome);
function precisaDaAba(nome) {
  if (!temAba(nome)) throw new Error("Volte ao início e entre com o seu código.");
}
const soQuem = () => ({ nome: pessoa.nome, codigo: pessoa.codigo });
const daChefia = () => Boolean(pessoa) && CHEFIA.includes(pessoa.cargo);
// em Vendas, quem também pode ficar no caixa recebe na hora o que ele mesmo vendeu
const recebeNaHora = () => Boolean(pessoa) && (temAba("caixa") || (temAba("consulta") && pessoa.todas.includes("caixa")));
function precisaReceber() { if (!recebeNaHora()) precisaDaAba("caixa"); }
const eMeu = (o) => daChefia() || Boolean(pessoa && o.atendente && o.atendente.codigo === pessoa.codigo);
function exigirMeu(o) { if (!eMeu(o)) throw new Error("Este orçamento é de outro vendedor."); return o; }
const VENDA_DIRETA = { nome: "Caixa", codigo: "CAIXA", cargo: "Caixa" };      // passou no caixa, sem vendedor

// os fechamentos vão para o computador do chatbot, onde o dono vê os de todos os caixas
const enviarFechamentos = async () => { if (caixa.dividida()) await livro.enviar(robo); };

// ---------- o que a tela pode pedir (ver preload.js) ----------

function ponte(canal, funcao) {
  ipcMain.handle(canal, (_evento, ...argumentos) => funcao(...argumentos));
}

function registrarPontes() {
  // catálogo (leitura, sem API)
  ponte("catalogo:obter", () => ({ estado: sincronizacao.resumo(), dados: sincronizacao.dados }));
  ponte("catalogo:conferir", () => sincronizacao.conferir());

  // alterações de produtos (gravação no GitHub): pede código + senha a CADA envio
  ponte("produtos:salvarAlteracoes", async (alteracoes, credenciais) => {
    const usuario = seguranca.verificar(credenciais || {}, "cadastrar");
    const resultado = await escrita.salvarAlteracoes(alteracoes, { autor: `${usuario.nome}, cód. ${usuario.codigo}` });
    sincronizacao.aceitar(resultado.texto, resultado.versao, resultado.commit);
    return { resumo: resultado.resumo, commit: resultado.commit, url: resultado.url };
  });

  // funcionários (área do proprietário)
  ponte("admin:estado", () => ({ temProprietario: seguranca.temProprietario(), sessao: seguranca.estadoSessao() }));
  ponte("admin:criarProprietario", (dados) => seguranca.criarProprietario(dados));
  ponte("admin:entrar", (credenciais) => seguranca.entrar(credenciais));
  ponte("admin:sair", () => seguranca.sair());
  ponte("admin:listar", () => seguranca.listar());
  ponte("admin:dadosParaCadastro", () => seguranca.dadosParaCadastro());
  ponte("admin:salvarUsuario", (dados) => seguranca.salvarUsuario(dados));
  ponte("admin:removerUsuario", (id) => seguranca.removerUsuario(id));
  ponte("descontos:autorizar", (dados) => seguranca.autorizarDesconto(dados));

  // tela inicial: quem abre cada parte
  ponte("acesso:entrar", (tela, credenciais) => { pessoa = entrou(noLugar(seguranca.entrarNaTela(credenciais || {}, String(tela)), String(tela))); return pessoa; });
  // já entrou e escolheu outra parte no início: não pede a senha de novo
  ponte("acesso:mudar", (tela) => {
    if (!pessoa || !pessoa.todas.includes(tela)) throw new Error("Volte ao início e entre com o seu código.");
    pessoa = noLugar(pessoa, tela);
    return pessoa;
  });
  // o relatório do dia tem os números da loja toda: só proprietário, com código + senha
  ponte("acesso:dono", (credenciais) => {
    const dono = seguranca.verificar(credenciais || {}, "proprietario");
    const quem = seguranca.atendente(dono.codigo);
    pessoa = entrou({ ...quem, telas: [...quem.telas, "relatorio"], todas: quem.telas });
    return pessoa;
  });
  const doDia = async (dia) => {
    precisaDaAba("relatorio");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dia))) throw new Error("Escolha o dia.");
    const [ano, mes, d] = dia.split("-").map(Number);
    return relatorioDoDia(dia, await caixa.periodo(+new Date(ano, mes - 1, d), +new Date(ano, mes - 1, d + 1)));
  };
  ponte("relatorio:dia", doDia);
  ponte("relatorio:imprimir", async (dia) => imprimirLista([cupom.cupomDoDia(await doDia(dia), preferencias.obter())]));
  // no início o código continua valendo, menos o da Área do dono, que pede a senha toda vez
  ponte("acesso:inicio", () => {
    posicionarPainel(null);
    if (pessoa) pessoa = { ...pessoa, telas: pessoa.telas.filter((t) => t !== "relatorio") };
    return pessoa;
  });
  ponte("acesso:sair", () => {
    conferidos.clear(); pessoa = null; posicionarPainel(null); });
  // quem faz o orçamento: só o código
  ponte("atendente:entrar", (credenciais) => entrou(seguranca.entrarNaTela(credenciais || {}, "consulta")));

  // abas Caixa e Galpão
  ponte("caixa:listar", async () => {
    if (!temAba("galpao")) precisaDaAba("caixa");
    const aberto = temAba("caixa") ? livro.situacao() : null;
    // vendedor só vê os orçamentos dos outros quando é ele que está no caixa
    const assumir = !temAba("galpao") && !daChefia() && pessoa.cargo !== "Caixa" && !(aberto.operador && aberto.operador.codigo === pessoa.codigo);
    const lista = await caixa.listar();
    return { ...lista, linhas: assumir ? [] : lista.linhas, aberto, assumir };
  });
  ponte("caixa:receber", async (uid, dados) => {
    precisaReceber();
    livro.exigirOperador(pessoa);
    if (!temAba("caixa")) {
      const { orcamento } = await caixa.buscar(String(uid));
      if (!orcamento.direta || !orcamento.atendente || orcamento.atendente.codigo !== pessoa.codigo) throw new Error("Este orçamento é recebido no Caixa.");
    }
    const pronto = await caixa.receber(String(uid), dados || {}, soQuem());
    livro.anotar(pronto);
    return pronto;
  });
  // Abertura, movimentos e fechamento. Quem está no caixa não recebe totais nem diferença: isso é só do dono.
  const quemEsta = () => { precisaReceber(); return `${pessoa.nome} (cód. ${pessoa.codigo})`; };
  const operando = () => { precisaDaAba("caixa"); const quem = quemEsta(); livro.exigirOperador(pessoa); return quem; };
  const notaDaAbertura = () => imprimirLista([cupom.cupomDaAbertura({ abertura: livro.exigirAberto().abertura, computador: os.hostname() }, preferencias.obter())], null, { direto: true });
  // abre e já imprime a nota; se a impressora falhar, o caixa fica aberto e a tela avisa
  ponte("caixa:abrir", async (centavos) => {
    livro.abrir({ centavos, quem: quemEsta(), operador: soQuem(), cargo: pessoa.cargo });
    try { await notaDaAbertura(); return { falha: "" }; } catch (erro) { return { falha: erro.message }; }
  });
  ponte("caixa:abertura", () => { precisaReceber(); return notaDaAbertura(); });
  ponte("caixa:situacao", () => { precisaReceber(); return livro.situacao(); });
  // sem credenciais: a própria pessoa que entrou assume o caixa
  ponte("caixa:trocar", ({ credenciais, motivo }) => {
    precisaReceber();
    const nova = credenciais ? entrou(noLugar(seguranca.entrarNaTela(credenciais, "caixa"), "caixa")) : pessoa;
    livro.trocar({ para: nova, motivo });
    pessoa = nova;
    return pessoa;
  });
  ponte("caixa:movimentar", (dados) => livro.movimentar({ ...dados, quem: operando() }));
  ponte("caixa:fechar", (contadoCentavos) => {
    livro.fechar({ contadoCentavos, quem: operando() });
    enviarFechamentos().catch(() => {});       // se falhar, o relógio tenta de novo
  });

  // fechamentos de todos os caixas da loja: só o dono
  const lerFechamento = async (uid) => livro.listar().find((f) => f.uid === uid) || robo.fechamento(String(uid));
  ponte("fechamentos:listar", async () => {
    precisaDaAba("relatorio");
    const todos = new Map(livro.listar().map((f) => [f.uid, { uid: f.uid, numero: f.numero, em: f.em, quem: f.quem, computador: f.computador, vendas: f.resumo.vendas, total_centavos: f.resumo.total_centavos, diferenca_centavos: f.diferenca_centavos }]));
    let falha = "";
    if (caixa.dividida()) {
      try { await enviarFechamentos(); for (const f of await robo.fechamentos()) todos.set(f.uid, f); } catch (erro) { falha = erro.message; }
    }
    return { falha, daLoja: caixa.dividida(), fechamentos: [...todos.values()].sort((a, b) => b.em.localeCompare(a.em)) };
  });
  ponte("fechamentos:ler", (uid) => { precisaDaAba("relatorio"); return lerFechamento(uid); });
  ponte("fechamentos:imprimir", async (uid) => { precisaDaAba("relatorio"); return imprimirLista([cupom.cupomDoFechamento(await lerFechamento(uid), preferencias.obter())]); });
  ponte("caixa:tirar", (uid, credenciais) => {
    precisaDaAba("caixa");
    return caixa.tirar(String(uid), seguranca.verificar(credenciais || {}, "tirar"));
  });
  ponte("galpao:separar", (uid, estado, versao) => { precisaDaAba("galpao"); return caixa.separar(String(uid), estado, soQuem(), { versao }); });
  ponte("galpao:imprimir", async (uid) => {
    precisaDaAba("galpao");
    const { orcamento, separacao, correcao, situacao } = await caixa.buscar(String(uid));
    if (situacao === "cancelado") throw new Error("Este pedido foi cancelado.");
    await imprimirLista([cupom.cupomDaSeparacao(orcamento, { ...preferencias.obter(), correcao })]);
    // versao: se foi corrigido enquanto imprimia, este papel já nasceu velho e a tela avisa
    if (!separacao || correcao) await caixa.separar(String(uid), "separando", soQuem(), { versao: versaoDe(orcamento), imprimiu: true });     // os outros veem que alguém já pegou
  });
  ponte("caixa:imprimir", async (uid) => {
    precisaReceber();
    const { orcamento, situacao, recebimento } = await caixa.buscar(String(uid));
    if (!temAba("caixa")) exigirMeu(orcamento);
    return imprimirCupons({ ...orcamento, tipo: "balcao", caixa: { situacao, recebimento } });     // no caixa sai só a nota, sem a comanda
  });

  // orçamentos e televendas
  // cada vendedor vê só os seus; a chefia vê os de todos
  ponte("orcamentos:listar", () => orcamentos.listar().filter(eMeu).reverse());
  ponte("orcamentos:meus", () => { precisaDaAba("consulta"); return caixa.meus(pessoa, daChefia()); });
  const autorizacaoDo = ({ desconto }, atendente, descontoProprio) => (desconto && desconto.autorizacao ? seguranca.conferirAutorizacao(desconto.autorizacao)
    : desconto && descontoProprio ? { ...atendente, descontoMaximo: descontoProprio } : null);     // o desconto que a própria pessoa pode dar
  ponte("orcamentos:corrigir", async (uid, pedido) => {
    precisaDaAba("consulta");
    if (!sincronizacao.dados) throw new Error("O catálogo ainda não foi carregado.");
    const { descontoProprio, telas, ...atendente } = seguranca.atendente(pessoa.codigo, "consulta");
    const pronto = await caixa.corrigir(String(uid), pedido, sincronizacao.dados, autorizacaoDo(pedido, atendente, descontoProprio), pessoa, daChefia());
    if (pedido.desconto && pedido.desconto.autorizacao) seguranca.consumirAutorizacao(pedido.desconto.autorizacao);
    caixa.sincronizar().catch(() => {});
    return pronto;
  });
  ponte("orcamentos:criar", (pedido) => {
    if (!sincronizacao.dados) throw new Error("O catálogo ainda não foi carregado.");
    const direta = pedido.vendaDireta === true && temAba("caixa");      // no caixa, sem vendedor
    if (!direta) precisaDaAba("consulta");
    if (pedido.direta) { precisaReceber(); livro.exigirOperador(pessoa); }
    const { descontoProprio, telas, ...atendente } = direta ? { ...VENDA_DIRETA, descontoProprio: 0 } : seguranca.atendente(pedido.atendente, "consulta");
    if (!direta && !conferidos.has(atendente.codigo)) throw new Error(`${atendente.nome} precisa entrar com a senha. Clique em "trocar".`);
    const idAutorizacao = pedido.desconto && pedido.desconto.autorizacao;
    const autorizacao = autorizacaoDo(pedido, atendente, descontoProprio);
    const orcamento = orcamentos.criar({ ...pedido, direta: direta || Boolean(pedido.direta) }, sincronizacao.dados, autorizacao, atendente);
    if (idAutorizacao) seguranca.consumirAutorizacao(idAutorizacao);
    caixa.sincronizar().catch(() => {});         // manda para o caixa; se falhar, o relógio tenta de novo
    return orcamento;
  });
  ponte("orcamentos:situacao", (id, situacao, credenciais) => {
    exigirMeu(buscarOrcamento(id));
    if (situacao === "cancelado") seguranca.verificar(credenciais || {}, "tirar");      // também tira da fila do caixa
    const mudou = orcamentos.mudarSituacao(Number(id), situacao);
    if (situacao === "cancelado") caixa.desistir([Number(id)], "Pedido cancelado").catch(() => {});
    return mudou;
  });
  // apagar histórico: SÓ proprietário, conferindo código + senha a cada vez
  ponte("orcamentos:apagar", async (ids, credenciais) => {
    seguranca.verificar(credenciais || {}, "proprietario");
    // sai da fila do caixa antes; se a rede falhar, quem está no caixa ainda pode tirar
    await caixa.desistir(ids === "todos" ? orcamentos.listar().map((o) => o.id) : (ids || []).map(Number), "Apagado do histórico").catch(() => {});
    return orcamentos.apagar(ids);
  });
  ponte("orcamentos:pdf", async (id) => {
    const arquivo = await salvarPdf(exigirMeu(buscarOrcamento(id)));
    const erro = await shell.openPath(arquivo);
    if (erro) throw new Error(`PDF salvo em ${arquivo}, mas não consegui abrir: ${erro}`);
    return arquivo;
  });
  // a notinha dos itens sai direto, sem abrir janela nenhuma
  // ref: o nº deste computador ou o uid (o orçamento pode ter sido feito em outro)
  const qualquer = async (ref) => exigirMeu(typeof ref === "string" ? (await caixa.buscar(ref)).orcamento : buscarOrcamento(ref));
  ponte("orcamentos:notinha", async (ref) => imprimirLista([cupom.notinhaDosItens(await qualquer(ref), preferencias.obter())], null, { direto: true }));
  ponte("orcamentos:imprimir", async (ref) => imprimirCupons(await qualquer(ref)));

  // pedidos do robô do WhatsApp
  ponte("robo:pedidos", () => robo.pedidos());
  ponte("robo:recebido", (id) => robo.recebido(id));
  ponte("robo:salvar", async (dados) => {
    seguranca.exigir("proprietario");
    if (preferencias.chatbotAqui()) throw new Error("O chatbot está neste computador. Desligue aqui antes de usar o de outro.");
    const salvas = preferencias.salvarRobo(dados || {});
    atualizarPainel();
    return { ...salvas.robo, esperando: preferencias.robo() ? (await robo.pedidos()).length : null };
  });

  // aba Chatbot
  ponte("chatbot:estado", () => estadoDoChatbot());
  ponte("chatbot:area", (area) => posicionarPainel(area));
  ponte("chatbot:tentar", () => (chatbot.estado().modo === "aqui" && !chatbot.robo ? chatbot.ligar() : atualizarPainel()));
  ponte("chatbot:aqui", async (ligado) => {
    seguranca.exigir("proprietario");
    preferencias.salvarChatbotAqui(Boolean(ligado));
    if (ligado) { mostrarBandeja(); await chatbot.ligar(); return; }
    esconderBandeja();
    await chatbot.parar();
    atualizarPainel();
  });

  // configurações
  ponte("preferencias:obter", () => ({
    ...preferencias.obter(),
    versaoPrograma: app.getVersion(),
    repositorio: REPOSITORIO,
    pastaPdfs: pastaDosPdfs(),
  }));
  ponte("preferencias:salvar", (mudancas) => {
    const salvas = preferencias.salvar(mudancas);
    if ("tema" in mudancas) nativeTheme.themeSource = TEMA_ELECTRON[salvas.tema];
    if ("intervaloMinutos" in mudancas) sincronizacao.mudarIntervalo(salvas.intervaloMinutos * 60 * 1000);
    return salvas;
  });
  ponte("pix:salvar", (dados) => {
    seguranca.exigir("proprietario");
    return preferencias.salvarPix(dados);
  });
  ponte("impressao:impressoras", async () => (janela ? (await janela.webContents.getPrintersAsync()).map((p) => p.name) : []));
  ponte("impressao:teste", () => imprimirTeste());
  ponte("github:definirToken", async (token) => {
    seguranca.exigir("proprietario");
    preferencias.definirToken(token);
    return escrita.testar();
  });
  ponte("github:removerToken", () => {
    seguranca.exigir("proprietario");
    preferencias.removerToken();
  });
  ponte("github:testar", () => escrita.testar());
  ponte("sistema:abrirPastaPdfs", () => {
    fs.mkdirSync(pastaDosPdfs(), { recursive: true });
    return shell.openPath(pastaDosPdfs());
  });

  // atualização do programa (procura e baixa dentro do próprio programa)
  ponte("atualizacao:estado", () => atualizacao.estado);
  ponte("atualizacao:procurar", () => atualizacao.procurar());
  ponte("atualizacao:instalar", () => atualizacao.instalar());
}

function buscarOrcamento(id) {
  const orcamento = orcamentos.buscar(Number(id));
  if (!orcamento) throw new Error(`Orçamento nº ${id} não encontrado.`);
  return orcamento;
}

// ---------- PDF (A4): Documentos\Orçamentos\<dia>\Orcamento-0001.pdf ----------

function pastaDosPdfs() {
  return path.join(app.getPath("documents"), "Orçamentos");
}

// pasta do dia em que o orçamento foi CRIADO (ano-mês-dia, para ficar em ordem)
function pastaDoDia(iso) {
  const d = new Date(iso);
  const dia = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return path.join(pastaDosPdfs(), dia);
}

async function qrDoPix(orcamento) {
  const texto = pixDoOrcamento(preferencias.obter().pix, orcamento);
  return texto ? { texto, imagem: await QRCode.toDataURL(texto, { margin: 1, width: 320 }) } : null;
}

async function paginaEscondida(html) {
  const escondida = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  await escondida.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  return escondida;
}

async function salvarPdf(orcamento) {
  const pix = await qrDoPix(orcamento);
  const comPix = pix && (!orcamento.entrega || orcamento.entrega.pagamento === "pix");
  const escondida = await paginaEscondida(paginaDoOrcamento(orcamento, preferencias.obter().nomeLoja, comPix ? pix.imagem : null));
  try {
    const pdf = await escondida.webContents.printToPDF({ pageSize: "A4", printBackground: true });
    const pasta = pastaDoDia(orcamento.criado_em);
    fs.mkdirSync(pasta, { recursive: true });
    const prefixo = orcamento.tipo === "televenda" ? "Televenda" : "Orcamento";
    const arquivo = path.join(pasta, `${prefixo}-${String(orcamento.id).padStart(4, "0")}.pdf`);
    fs.writeFileSync(arquivo, pdf);
    return arquivo;
  } finally {
    escondida.destroy();
  }
}

// ---------- cupom (impressora térmica) ----------
// Balcão: nota do cliente. Televendas: comanda de entrega + nota do cliente (dois cortes).
// Sem impressora térmica configurada: abre a impressão do Windows com os cupons em 80 mm.

async function imprimirCupons(orcamento) {
  const pix = await qrDoPix(orcamento);
  return imprimirLista(cupom.cuponsDo(orcamento, { nomeLoja: preferencias.obter().nomeLoja, pix: pix ? pix.texto : null }), pix);
}

// direto: sem impressora térmica escolhida, usa a impressora padrão do Windows sem perguntar
async function imprimirLista(cupons, pix = null, { direto = false } = {}) {
  const { impressoraCupom } = preferencias.obter();
  if (impressoraCupom) {
    await enviarRaw(impressoraCupom, cupom.escpos(cupons));
    return { termica: true, cupons: cupons.map((c) => c.titulo) };
  }
  if (direto) {
    const padrao = (await janela.webContents.getPrintersAsync()).find((p) => p.isDefault);
    if (!padrao || /pdf|xps|onenote|fax/i.test(padrao.name)) throw new Error("escolha a impressora em Configurações.");      // essas "impressoras" só abrem uma janela para salvar
  }
  const escondida = await paginaEscondida(cupom.html(cupons, pix ? pix.imagem : null));
  return new Promise((resolver, rejeitar) => {
    escondida.webContents.print({ printBackground: true, silent: direto }, (ok, motivo) => {
      escondida.destroy();
      if (ok || motivo === "cancelled") resolver({ termica: false, cupons: cupons.map((c) => c.titulo) });
      else rejeitar(new Error(`Não consegui imprimir: ${motivo}`));
    });
  });
}

async function imprimirTeste() {
  const { nomeLoja, impressoraCupom, pix } = preferencias.obter();
  if (!impressoraCupom) throw new Error("Escolha a impressora do cupom primeiro.");
  const exemplo = {
    id: 0, tipo: "balcao", criado_em: new Date().toISOString(),
    atendente: { nome: "Teste de impressão", codigo: "000" }, cliente: "", observacao: "Cupom de teste: confira acentos (ÁÉÍÓÚ ãõ ç) e o corte.",
    itens: [{ codigo: "0000", nome: "Produto de teste", descricao_modalidade: "Unidade", quantidade: 1, preco_centavos: 100, subtotal_centavos: 100 }],
    subtotal_centavos: 100, desconto: null, entrega: null, total_centavos: 100,
  };
  const textoPix = pix.chave ? montarPix(pix, 100, "TESTE") : null;
  await enviarRaw(impressoraCupom, cupom.escpos(cupom.cuponsDo(exemplo, { nomeLoja, pix: textoPix })));
}

// Sair de verdade: espera o robô guardar tudo e soltar o WhatsApp (no máximo 8 segundos).
app.on("before-quit", () => { saindo = true; });
app.on("will-quit", (evento) => {
  if (!chatbot || !(chatbot.robo || chatbot.ligando)) return;
  evento.preventDefault();
  Promise.race([chatbot.parar(), new Promise((ok) => { setTimeout(ok, 8000); })])
    .catch((erro) => console.error(erro.message))
    .finally(() => app.exit(0));       // app.quit() de novo não faz nada aqui; exit ainda avisa o atualizador ("quit")
});

app.on("window-all-closed", () => {
  if (sincronizacao) sincronizacao.parar();
  app.quit();
});
