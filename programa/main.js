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
//   pontes.js         → o que cada aparelho pode pedir, com as regras de quem entrou nele
//   telefone.js       → as mesmas telas no telefone, pelo endereço do chatbot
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
const { Seguranca } = require("./seguranca.js");
const { CadastroDaLoja } = require("./funcionarios.js");
const { Nuvem } = require("./nuvem.js");
const { diaLocal } = require("./chatbot/src/relatorios.js");
const { Orcamentos, paginaDoOrcamento } = require("./orcamentos.js");
const { Preferencias } = require("./preferencias.js");
const { Atualizacao } = require("./atualizacao.js");
const cupom = require("./cupom.js");
const { pixDoOrcamento, montarPix } = require("./pix.js");
const { enviarRaw } = require("./impressao.js");
const { RoboWhatsapp } = require("./robo.js");
const { Chatbot } = require("./chatbot.js");
const { Caixa } = require("./caixa.js");
const { LivroCaixa } = require("./fechamento.js");
const { criarPontes } = require("./pontes.js");
const { Telefone, LivrosDeTelefone } = require("./telefone.js");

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
let nuvem;                // o GitHub como servidor dos funcionários e dos relatórios
let cadastro;             // os mesmos funcionários em todos os computadores
let preferencias;
let escrita;
let atualizacao;
let robo;
let chatbot;
let caixa;
let aparelho;               // o que esta janela pode pedir e quem está nela (pontes.js)
let telefone;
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

  nuvem = new Nuvem({ repositorio: process.env.ALENC_REPOSITORIO_DADOS || configuracao.repositorioDados, obterToken: () => preferencias.token("tokenDados"), arquivoEnviados: path.join(pasta, "enviados-github.json"), apiBase: process.env.ALENC_API_DADOS || undefined, computador: os.hostname() });
  robo = new RoboWhatsapp({ obter: () => chatbot.ligacao() });
  chatbot = new Chatbot({
    pasta: path.join(pasta, "chatbot"),
    pastaAntiga: process.env.ALENC_PASTA_ZAP || path.join(app.getPath("appData"), "Zap Pedidos"),
    porta: Number(process.env.ALENC_PORTA_CHATBOT) || undefined,
    preferencias,
    aoMudar: () => atualizarPainel(),
    anexo: (req, res, url) => telefone.atender(req, res, url),
    // os outros computadores da loja pedem a lista a este; ligado ao GitHub, ele repassa a de lá
    funcionarios: (daqui) => ({ ler: () => (nuvem.ligada() ? nuvem.funcionarios() : daqui.ler()), salvar: (dados) => (nuvem.ligada() ? nuvem.salvarFuncionarios(dados) : daqui.salvar(dados)) }),
  });
  orcamentos = new Orcamentos(path.join(pasta, "orcamentos.json"));
  caixa = new Caixa({ orcamentos, robo, dividida: () => chatbot.estado().modo !== null, computador: os.hostname() });
  const livro = new LivroCaixa(path.join(pasta, "caixa"), os.hostname());
  const livrosDeTelefone = new LivrosDeTelefone(path.join(pasta, "caixa"));
  const livros = { de: () => livro, todos: () => [livro, ...livrosDeTelefone.todos()] };
  // os fechamentos vão para o computador do chatbot, onde o dono vê os de todos os caixas
  const enviarFechamentos = async () => { if (caixa.dividida()) for (const l of livros.todos()) await l.enviar(robo); };
  setInterval(() => enviarFechamentos().catch(() => { /* tenta de novo */ }), 60000);
  setInterval(() => caixa.sincronizar().catch(() => { /* rede ou chatbot fora do ar: tenta de novo */ }), 20000);
  seguranca = new Seguranca(path.join(pasta, "seguranca.json"));
  // funcionários iguais em todos os computadores. Quem saiu do cadastro, ou mudou de função, perde o acesso na hora.
  cadastro = new CadastroDaLoja({
    seguranca, dividida: () => nuvem.ligada() || chatbot.estado().modo !== null,
    robo: { funcionarios: () => (nuvem.ligada() ? nuvem : robo).funcionarios(), salvarFuncionarios: (dados) => (nuvem.ligada() ? nuvem : robo).salvarFuncionarios(dados) },
    aoMudar: () => { if (aparelho) aparelho.conferirPessoa(); },
  });
  const buscarCadastro = () => cadastro.sincronizar().catch(() => { /* sem rede: vale a cópia daqui */ });
  setTimeout(buscarCadastro, 3000);
  setInterval(buscarCadastro, 20000);
  // o dono vê os relatórios de casa: quem manda é o computador do chatbot, que tem os pedidos da loja toda
  setInterval(enviarRelatorios, 5 * 60000);
  setTimeout(enviarRelatorios, 20000);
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

  const partes = { seguranca, sincronizacao, escrita, orcamentos, caixa, preferencias, robo, livros, enviarFechamentos, cadastro, nuvem };
  aparelho = criarPontes({ ...partes, imprimir: { lista: imprimirLista, orcamento: imprimirCupons } });
  telefone = new Telefone({
    arquivo: path.join(pasta, "telefones.json"), livros: livrosDeTelefone,
    partes,
    novaSeguranca: () => new Seguranca(path.join(pasta, "seguranca.json")),
    preferencias: preferenciasDaTela, salvarPreferencias, pdf: salvarPdf,
  });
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

// Quem está no programa entra no painel com o próprio nome, sem outra senha: o relatório mostra quem atendeu.
// true = o painel já foi aberto com esta pessoa. Chatbot de versão antiga em outro computador: continua com o login de lá.
let noPainel = null;
async function entrarNoPainel() {
  const pessoa = aparelho.quem();
  const endereco = chatbot.endereco();
  if (!pessoa || !painel || !endereco || !aparelho.temAba("chatbot")) return false;
  if (noPainel && noPainel.codigo === pessoa.codigo && Date.now() - noPainel.em < 10 * 3600000) return true;
  try {
    const { token, duracao } = await robo.entrarNoPainel(pessoa);
    if (noPainel) robo.sairDoPainel(noPainel.token).catch(() => { /* vence sozinha */ });
    noPainel = { codigo: pessoa.codigo, token, em: Date.now() };
    await painel.webContents.session.cookies.set({ url: endereco, name: "sessao", value: token, httpOnly: true, sameSite: "strict", expirationDate: (Date.now() + duracao) / 1000 });
    await painel.webContents.loadURL(endereco).catch(() => { /* did-fail-load já avisa */ });
    return true;
  } catch { return false; }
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
    noPainel = null;
    painel.webContents.loadURL(codigo ? `${endereco}/#codigo=${codigo}` : endereco).catch(() => { /* did-fail-load já avisa */ }).then(entrarNoPainel);
  } else if (painel) {
    painel.setVisible(false);
    painel.webContents.loadURL("about:blank").catch(() => {});
  }
  avisarChatbot();
}

function posicionarPainel(area) {
  if (!painel) return;
  const visivel = Boolean(area) && aparelho.temAba("chatbot") && estadoDoChatbot().situacao === "ligado";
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

// ---------- o que a tela pode pedir (ver preload.js) ----------

function ponte(canal, funcao) {
  ipcMain.handle(canal, (_evento, ...argumentos) => funcao(...argumentos));
}

const enviarRelatorios = () => (chatbot.robo && nuvem.ligada() ? nuvem.enviarRelatorios(robo, diaLocal(Date.now())).catch(() => { /* fica em nuvem.erro; tenta de novo */ }) : null);

function preferenciasDaTela() {
  return { ...preferencias.obter(), repositorioDados: nuvem.repositorio, nuvem: { erro: nuvem.erro, outroManda: nuvem.outroManda }, versaoPrograma: app.getVersion(), repositorio: REPOSITORIO, pastaPdfs: pastaDosPdfs() };
}

function salvarPreferencias(mudancas) {
  const salvas = preferencias.salvar(mudancas);
  if ("tema" in mudancas) nativeTheme.themeSource = TEMA_ELECTRON[salvas.tema];
  if ("intervaloMinutos" in mudancas) sincronizacao.mudarIntervalo(salvas.intervaloMinutos * 60 * 1000);
  return salvas;
}

const listarImpressoras = async () => (janela ? (await janela.webContents.getPrintersAsync()).map((p) => p.name) : []);

function registrarPontes() {
  const { canais } = aparelho;
  // saiu da tela: o painel do chatbot some junto
  const especiais = {
    "acesso:inicio": () => { posicionarPainel(null); return canais["acesso:inicio"](); },
    "acesso:sair": () => { posicionarPainel(null); return canais["acesso:sair"](); },
  };
  for (const canal of ["acesso:entrar", "acesso:mudar", "acesso:dono", "caixa:trocar"]) especiais[canal] = async (...a) => { const pessoa = await canais[canal](...a); await entrarNoPainel(); return pessoa; };
  // no computador a nota em PDF fica em Documentos, junto das outras, e já abre
  for (const canal of ["nota:pdf", "relatorio:pdf"]) especiais[canal] = async (...a) => {
    const { nome, base64 } = await canais[canal](...a);
    const arquivo = path.join(pastaDosPdfs(), "Notas", nome);
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.writeFileSync(arquivo, Buffer.from(base64, "base64"));
    const erro = await shell.openPath(arquivo);
    if (erro) throw new Error(`A nota está em ${arquivo}, mas não consegui abrir: ${erro}`);
    return nome;
  };
  for (const [canal, funcao] of Object.entries(canais)) ponte(canal, especiais[canal] || funcao);

  ponte("orcamentos:pdf", async (id) => {
    const arquivo = await salvarPdf(aparelho.meuOrcamento(id));
    const erro = await shell.openPath(arquivo);
    if (erro) throw new Error(`PDF salvo em ${arquivo}, mas não consegui abrir: ${erro}`);
    return arquivo;
  });
  ponte("robo:salvar", async (dados) => {
    // programa novo, sem ninguém cadastrado: os funcionários vêm do servidor, e a chave já prova que é da loja
    if (seguranca.temProprietario()) seguranca.exigir("proprietario");
    if (preferencias.chatbotAqui()) throw new Error("O chatbot está neste computador. Desligue aqui antes de usar o de outro.");
    const salvas = preferencias.salvarRobo(dados || {});
    atualizarPainel();
    if (!preferencias.robo()) return { ...salvas.robo, esperando: null };
    const esperando = (await robo.pedidos()).length;
    await cadastro.sincronizar();
    return { ...salvas.robo, esperando };
  });

  // funcionários e relatórios pelo GitHub
  ponte("nuvem:ligar", async (token) => {
    if (seguranca.temProprietario()) seguranca.exigir("proprietario");         // programa novo: os funcionários vêm de lá
    const limpo = String(token || "").trim();
    await nuvem.testar(limpo);
    preferencias.definirToken(limpo, "tokenDados");
    nuvem.esquecer();
    await cadastro.sincronizar();
    enviarRelatorios();
  });
  ponte("nuvem:desligar", () => { seguranca.exigir("proprietario"); preferencias.removerToken("tokenDados"); nuvem.esquecer(); });
  ponte("nuvem:assumir", async () => { seguranca.exigir("proprietario"); nuvem.assumir(); await enviarRelatorios(); if (nuvem.erro) throw new Error(nuvem.erro); });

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

  // telefones liberados: quem tem o QR Code entra na tela de senha, por isso só o dono vê
  const telefones = async () => {
    seguranca.exigir("proprietario");
    if (!chatbot.robo) return { ligado: false, enderecos: [], aparelhos: [] };
    const enderecos = await Promise.all((await chatbot.robo.enderecos()).map(async ({ url, fora }) => { const completo = `${url}/loja/#convite=${telefone.convite()}`; return { url: `${url}/loja/`, fora, qr: await QRCode.toDataURL(completo, { margin: 2, width: 360 }) }; }));
    return { ligado: true, enderecos, aparelhos: telefone.listar() };
  };
  ponte("telefones:estado", telefones);
  ponte("telefones:remover", (id) => { seguranca.exigir("proprietario"); telefone.remover(String(id)); return telefones(); });
  ponte("telefones:trocar", () => { seguranca.exigir("proprietario"); telefone.trocarConvite(); return telefones(); });

  // configurações
  ponte("preferencias:obter", preferenciasDaTela);
  ponte("preferencias:salvar", salvarPreferencias);
  ponte("impressao:impressoras", listarImpressoras);
  ponte("impressao:teste", () => imprimirTeste());
  ponte("sistema:abrirPastaPdfs", () => {
    fs.mkdirSync(pastaDosPdfs(), { recursive: true });
    return shell.openPath(pastaDosPdfs());
  });

  // atualização do programa (procura e baixa dentro do próprio programa)
  ponte("atualizacao:estado", () => atualizacao.estado);
  ponte("atualizacao:procurar", () => atualizacao.procurar());
  ponte("atualizacao:instalar", () => atualizacao.instalar());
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

async function imprimirCupons(orcamento, opcoes) {
  const pix = await qrDoPix(orcamento);
  return imprimirLista(cupom.cuponsDo(orcamento, { nomeLoja: preferencias.obter().nomeLoja, pix: pix ? pix.texto : null }), pix, opcoes);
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
