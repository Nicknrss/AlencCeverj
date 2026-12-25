// Programa de orçamentos (Electron) — o "cérebro" que roda por trás da janela.
//
//   sincronizacao.js  → mantém produtos e preços iguais ao GitHub (sem API), com cópia local
//   github.js         → envia as alterações de produtos para o GitHub (API + token)
//   seguranca.js      → funcionários (código + senha + cargo), operador do caixa e descontos
//   orcamentos.js     → orçamentos e pedidos de televendas salvos no computador + página do PDF
//   cupom.js / pix.js → cupom da impressora térmica (nota do cliente e comanda de entrega) com Pix
//   impressao.js      → manda o cupom direto para a impressora térmica
//   robo.js           → busca os pedidos aprovados no robô do WhatsApp (Televendas)
//   preferencias.js   → tema, loja, intervalo, impressora, Pix e token (Configurações)
//   atualizacao.js    → procura versão nova do programa no GitHub ao abrir
//
// A tela (pasta tela/) só conversa com este arquivo pelo preload.js.

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow, dialog, ipcMain, nativeTheme, safeStorage, shell } = require("electron");
const QRCode = require("qrcode");
const { Sincronizacao } = require("./sincronizacao.js");
const { EscritaGithub } = require("./github.js");
const { Seguranca } = require("./seguranca.js");
const { Orcamentos, paginaDoOrcamento } = require("./orcamentos.js");
const { Preferencias } = require("./preferencias.js");
const { Atualizacao } = require("./atualizacao.js");
const cupom = require("./cupom.js");
const { pixDoOrcamento, montarPix } = require("./pix.js");
const { enviarRaw } = require("./impressao.js");
const { RoboWhatsapp } = require("./robo.js");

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

// ALENC_PASTA_DADOS: pasta separada para testar sem misturar com os dados de verdade.
if (process.env.ALENC_PASTA_DADOS) app.setPath("userData", process.env.ALENC_PASTA_DADOS);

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

  robo = new RoboWhatsapp({ obter: () => preferencias.robo() });
  orcamentos = new Orcamentos(path.join(pasta, "orcamentos.json"));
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
}

function criarJanela() {
  janela = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1100,
    minHeight: 640,
    title: "Orçamentos",
    icon: path.join(__dirname, "tela", "icones", "icone-512.png"),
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
  });
  // Voltou para o programa: confere o GitHub na hora.
  janela.on("focus", () => sincronizacao.conferir());
  janela.on("closed", () => { janela = null; });
}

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

  // operador do caixa (quem atende)
  ponte("operador:estado", () => seguranca.operadorAtual());
  ponte("operador:entrar", (credenciais) => seguranca.entrarOperador(credenciais));
  ponte("operador:sair", () => seguranca.sairOperador());

  // orçamentos e televendas
  ponte("orcamentos:listar", () => orcamentos.listar().reverse());
  ponte("orcamentos:criar", (pedido) => {
    if (!sincronizacao.dados) throw new Error("O catálogo ainda não foi carregado.");
    const atendente = seguranca.operadorAtual();
    if (!atendente) throw new Error("SEM_OPERADOR");
    const idAutorizacao = pedido.desconto && pedido.desconto.autorizacao;
    const autorizacao = idAutorizacao ? seguranca.conferirAutorizacao(idAutorizacao) : null;
    const orcamento = orcamentos.criar(pedido, sincronizacao.dados, autorizacao, atendente);
    if (idAutorizacao) seguranca.consumirAutorizacao(idAutorizacao);
    return orcamento;
  });
  ponte("orcamentos:situacao", (id, situacao) => orcamentos.mudarSituacao(Number(id), situacao));
  // apagar histórico: SÓ proprietário, conferindo código + senha a cada vez
  ponte("orcamentos:apagar", (ids, credenciais) => {
    seguranca.verificar(credenciais || {}, "proprietario");
    return orcamentos.apagar(ids);
  });
  ponte("orcamentos:pdf", async (id) => {
    const arquivo = await salvarPdf(buscarOrcamento(id));
    const erro = await shell.openPath(arquivo);
    if (erro) throw new Error(`PDF salvo em ${arquivo}, mas não consegui abrir: ${erro}`);
    return arquivo;
  });
  ponte("orcamentos:imprimir", (id) => imprimirCupons(buscarOrcamento(id)));

  // pedidos do robô do WhatsApp
  ponte("robo:pedidos", () => robo.pedidos());
  ponte("robo:recebido", (id) => robo.recebido(id));
  ponte("robo:salvar", async (dados) => {
    seguranca.exigir("proprietario");
    const salvas = preferencias.salvarRobo(dados || {});
    return { ...salvas.robo, esperando: preferencias.robo() ? (await robo.pedidos()).length : null };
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
  const { nomeLoja, impressoraCupom } = preferencias.obter();
  const pix = await qrDoPix(orcamento);
  const cupons = cupom.cuponsDo(orcamento, { nomeLoja, pix: pix ? pix.texto : null });
  if (impressoraCupom) {
    await enviarRaw(impressoraCupom, cupom.escpos(cupons));
    return { termica: true, cupons: cupons.map((c) => c.titulo) };
  }
  const escondida = await paginaEscondida(cupom.html(cupons, pix ? pix.imagem : null));
  return new Promise((resolver, rejeitar) => {
    escondida.webContents.print({ printBackground: true }, (ok, motivo) => {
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

app.on("window-all-closed", () => {
  if (sincronizacao) sincronizacao.parar();
  app.quit();
});
