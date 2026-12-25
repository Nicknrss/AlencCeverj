// O programa no telefone: serve as MESMAS telas (pasta tela/) pelo endereço do chatbot, em /loja/, com as mesmas
// regras do computador (pontes.js). Cada telefone tem a sua pessoa; os dados são os deste computador.
//
// - Só entra telefone liberado: o dono mostra um QR Code (Configurações > Telefones) e o aparelho ganha uma
//   credencial própria (cookie). Sem ela não dá nem para tentar uma senha.
// - O telefone não imprime. No lugar, cada pedido tem a sua nota em PDF.
// - Token do GitHub, atualização do programa e onde o chatbot roda: só no computador.
// - O caixa do telefone é de cada pessoa (caixa/telefone-<código>), com abertura e fechamento próprios.

"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { criarPontes } = require("./pontes.js");
const { LivroCaixa } = require("./fechamento.js");

const TELA = path.join(__dirname, "tela");
const PROPRIOS = path.join(__dirname, "telefone");
const TIPOS = { ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const CABECALHOS = {
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
};
const MB = 1024 * 1024;
const PARADO = 12 * 3600000;                 // sem usar por este tempo: precisa entrar de novo
const VALIDADE = 365 * 86400;                // do telefone liberado, em segundos
const NOVOS_POR_HORA = 30;
const SO_NO_COMPUTADOR = /^(github|impressao):|:imprimir$|^caixa:abertura$/;      // o telefone não imprime: abre a nota em PDF
const hash = (texto) => crypto.createHash("sha256").update(String(texto)).digest("hex");

class LivrosDeTelefone {
  constructor(pasta) { this.pasta = pasta; this.livros = new Map(); }

  livro(codigo, nome) {
    if (!/^[A-Z0-9-]{1,10}$/.test(codigo)) throw new Error("Código inválido.");
    if (!this.livros.has(codigo)) this.livros.set(codigo, new LivroCaixa(path.join(this.pasta, `telefone-${codigo}`)));
    const livro = this.livros.get(codigo);
    livro.computador = `Telefone de ${nome || codigo}`;
    return livro;
  }

  de({ codigo, nome }) { return this.livro(codigo, nome); }

  todos() {
    if (fs.existsSync(this.pasta)) {
      for (const n of fs.readdirSync(this.pasta)) {
        const achou = n.match(/^telefone-([A-Z0-9-]{1,10})$/);
        if (achou && !this.livros.has(achou[1])) this.livro(achou[1]);
      }
    }
    return [...this.livros.values()];
  }
}

function lerJson(req) {
  return new Promise((resolver, rejeitar) => {
    const partes = [];
    let total = 0;
    req.on("data", (p) => { total += p.length; if (total > MB) { rejeitar(new Error("Pedido grande demais.")); req.destroy(); } else partes.push(p); });
    req.on("end", () => { try { resolver(JSON.parse(Buffer.concat(partes).toString("utf8") || "{}")); } catch { rejeitar(new Error("Pedido inválido.")); } });
    req.on("error", rejeitar);
  });
}

// novaSeguranca(): cada telefone confere senha e erros por conta própria, no mesmo cadastro de funcionários
// preferencias(), pdf(orcamento) → caminho: o que depende de onde o programa roda
class Telefone {
  constructor({ arquivo, livros, partes, novaSeguranca, preferencias, salvarPreferencias, pdf, agora = () => Date.now() }) {
    Object.assign(this, { arquivo, livros, partes, novaSeguranca, preferencias, salvarPreferencias, pdf, agora });
    this.sessoes = new Map();
    // os nomes do preload.js, para a página ter exatamente os mesmos pedidos do computador
    const preload = fs.readFileSync(path.join(__dirname, "preload.js"), "utf8");
    this.nomes = Object.fromEntries([...preload.matchAll(/^\s+(\w+): pedir\("([\w:]+)"\)/gm)].map((m) => [m[1], m[2]]));
  }

  // ---------- telefones liberados ----------

  ler() {
    if (!this.dados) {
      try { this.dados = JSON.parse(fs.readFileSync(this.arquivo, "utf8")); } catch { this.dados = null; }
      if (!this.dados || !this.dados.convite) this.gravar({ convite: crypto.randomBytes(16).toString("hex"), aparelhos: [] });
    }
    return this.dados;
  }

  gravar(dados) {
    this.dados = dados;
    fs.mkdirSync(path.dirname(this.arquivo), { recursive: true });
    fs.writeFileSync(`${this.arquivo}.tmp`, JSON.stringify(dados, null, 2), "utf8");
    fs.renameSync(`${this.arquivo}.tmp`, this.arquivo);
  }

  convite() { return this.ler().convite; }
  listar() { return this.ler().aparelhos.map(({ id, nome, desde, pessoa }) => ({ id, nome, desde, pessoa })); }

  remover(id) {
    this.sairDoPainel(this.sessoes.get(id));
    this.gravar({ ...this.ler(), aparelhos: this.ler().aparelhos.filter((a) => a.id !== id) });
    this.sessoes.delete(id);
  }

  // convite novo: quem tinha o QR Code antigo não entra mais, e todos os telefones precisam ser liberados de novo
  trocarConvite() {
    this.gravar({ convite: crypto.randomBytes(16).toString("hex"), aparelhos: [] });
    for (const s of this.sessoes.values()) this.sairDoPainel(s);
    this.sessoes.clear();
  }

  aparelhoDe(req) {
    const [, token] = String(req.headers.cookie || "").match(/(?:^|; )aparelho=([a-f0-9]{64})/) || [];
    return token ? this.ler().aparelhos.find((a) => a.hash === hash(token)) || null : null;
  }

  liberar(req, res, convite) {
    if (!this.aparelhoDe(req)) {
      const certo = Buffer.from(hash(this.convite()));
      if (!crypto.timingSafeEqual(certo, Buffer.from(hash(convite)))) return this.responder(res, 403, { erro: "Este QR Code não vale mais. Peça um novo ao dono." });
      // muitos seguidos não é gente chegando: é alguém querendo tentar senhas com aparelhos novos
      const recentes = this.ler().aparelhos.filter((a) => this.agora() - Date.parse(a.desde) < 3600000).length;
      if (recentes >= NOVOS_POR_HORA) return this.responder(res, 429, { erro: "Muitos telefones liberados agora. Tente daqui a uma hora." });
      const token = crypto.randomBytes(32).toString("hex");
      const nome = (String(req.headers["user-agent"]).match(/iPhone|iPad|Android|Windows|Mac/) || ["Aparelho"])[0];
      this.gravar({ ...this.ler(), aparelhos: [...this.ler().aparelhos, { id: crypto.randomUUID(), hash: hash(token), nome, desde: new Date(this.agora()).toISOString(), pessoa: "" }] });
      const https = req.socket.encrypted || req.headers["x-forwarded-proto"] === "https";
      res.setHeader("Set-Cookie", `aparelho=${token}; Path=/loja/; HttpOnly; SameSite=Strict; Max-Age=${VALIDADE}${https ? "; Secure" : ""}`);
    }
    return this.responder(res, 200, { ok: true });
  }

  // ---------- o que cada telefone pode pedir ----------

  sessao(aparelho) {
    let s = this.sessoes.get(aparelho.id);
    if (!s || this.agora() - s.visto > PARADO) {
      this.sairDoPainel(s);
      s = this.montar(aparelho);
      this.sessoes.set(aparelho.id, s);
    }
    s.visto = this.agora();
    return s;
  }

  montar(aparelho) {
    const semImpressora = async () => { throw new Error("O telefone não imprime."); };
    const pontes = criarPontes({ ...this.partes, imprimir: { lista: semImpressora, orcamento: semImpressora }, seguranca: this.novaSeguranca(), livros: { de: (p) => this.livros.de(p), todos: this.partes.livros.todos }, telefone: true });
    const canais = Object.fromEntries(Object.entries(pontes.canais).filter(([canal]) => !SO_NO_COMPUTADOR.test(canal)));
    const lembrar = (canal) => {
      const original = canais[canal];
      canais[canal] = async (...a) => {
        const pessoa = await original(...a);
        const dados = this.ler();
        const deste = dados.aparelhos.find((x) => x.id === aparelho.id);
        if (deste && deste.pessoa !== pessoa.nome) { deste.pessoa = pessoa.nome; this.gravar(dados); }
        return pessoa;
      };
    };
    lembrar("acesso:entrar");
    lembrar("acesso:dono");
    for (const canal of ["robo:pedidos", "robo:recebido"]) {
      const original = canais[canal];
      canais[canal] = (...a) => { if (!pontes.temAba("televendas")) throw new Error("Volte ao início e entre com o seu código."); return original(...a); };
    }
    const doDono = (funcao) => (...a) => { pontes.exigirDono(); return funcao(...a); };
    Object.assign(canais, {
      "catalogo:estado": () => this.partes.sincronizacao.resumo(),
      "preferencias:obter": () => this.preferencias(),
      "preferencias:salvar": doDono(({ tema, ...mudancas } = {}) => this.salvarPreferencias(mudancas)),
      "orcamentos:pdf": async (id) => { const arquivo = await this.pdf(pontes.meuOrcamento(id)); return { nome: path.basename(arquivo), base64: fs.readFileSync(arquivo).toString("base64") }; },
    });
    return { canais, conferir: pontes.conferirPessoa, quem: pontes.quem, temAba: pontes.temAba, painel: null };
  }

  // ---------- painel do chatbot dentro da aba WhatsApp ----------

  sairDoPainel(s) {
    if (!s || !s.painel) return;
    this.partes.robo.sairDoPainel(s.painel.token).catch(() => { /* a sessão vence sozinha */ });
    s.painel = null;
  }

  // a pessoa daqui entra no painel com o próprio nome; saiu ou trocou, a entrada antiga deixa de valer
  acertarPainel(s) {
    const quem = s.quem();
    if (s.painel && (!quem || quem.codigo !== s.painel.codigo)) this.sairDoPainel(s);
  }

  async entrarNoPainel(req, res, s) {
    if (!s.temAba("chatbot")) return this.responder(res, 400, { erro: "Volte ao início e entre com o seu código." });
    this.sairDoPainel(s);
    const { codigo, nome, cargo, cargos } = s.quem();
    try {
      const { token, duracao } = await this.partes.robo.entrarNoPainel({ codigo, nome, cargo, cargos });
      s.painel = { codigo, token };
      const https = req.socket.encrypted || req.headers["x-forwarded-proto"] === "https";
      res.setHeader("Set-Cookie", `sessao=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(duracao / 1000)}${https ? "; Secure" : ""}`);
    } catch (erro) { return this.responder(res, 400, { erro: erro.message }); }
    return this.responder(res, 200, { valor: true });
  }

  // ---------- páginas e pedidos (chatbot/src/servidor.js entrega aqui o que começa com /loja) ----------

  responder(res, codigo, dados, comprimir = false) {
    let corpo = Buffer.from(JSON.stringify(dados));
    const zip = comprimir && corpo.length > 4096;        // o catálogo inteiro passa por aqui
    if (zip) corpo = zlib.gzipSync(corpo);
    res.writeHead(codigo, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...(zip ? { "Content-Encoding": "gzip" } : {}), ...CABECALHOS });
    res.end(corpo);
    return true;
  }

  async atender(req, res, url) {
    const caminho = url.pathname;
    if (caminho === "/loja") { res.writeHead(302, { Location: "/loja/" }); res.end(); return true; }
    if (!caminho.startsWith("/loja/")) return false;
    const nome = caminho.slice("/loja/".length);
    if (req.method === "GET") return this.pagina(res, nome);
    if (req.method !== "POST" || !nome.startsWith("api/")) return this.responder(res, 404, { erro: "Não existe." });
    // só JSON: página de outro site não consegue mandar pedido no lugar da pessoa
    if (!/^application\/json\b/.test(req.headers["content-type"] || "")) return this.responder(res, 415, { erro: "Envie JSON." });
    let corpo;
    try { corpo = await lerJson(req); } catch (erro) { return this.responder(res, 400, { erro: erro.message }); }
    const canal = decodeURIComponent(nome.slice(4));
    if (canal === "liberar") return this.liberar(req, res, corpo && corpo.convite);
    const aparelho = this.aparelhoDe(req);
    if (!aparelho) return this.responder(res, 401, { erro: "Este telefone ainda não foi liberado." });
    const sessao = this.sessao(aparelho);
    const { canais } = sessao;
    sessao.conferir();
    this.acertarPainel(sessao);
    if (canal === "chatbot:entrar") return this.entrarNoPainel(req, res, sessao);
    if (!Object.hasOwn(canais, canal)) return this.responder(res, 404, { erro: "Isto só dá para fazer no computador." });
    const argumentos = corpo && Array.isArray(corpo.argumentos) ? corpo.argumentos.map((a) => (a === null ? undefined : a)) : [];
    try {
      const valor = (await canais[canal](...argumentos)) ?? null;
      this.acertarPainel(sessao);
      return this.responder(res, 200, { valor }, /\bgzip\b/.test(req.headers["accept-encoding"] || ""));
    } catch (erro) {
      return this.responder(res, 400, { erro: erro.message });
    }
  }

  pagina(res, nome) {
    const mandar = (tipo, conteudo) => { res.writeHead(200, { "Content-Type": tipo, "Cache-Control": "no-cache", ...CABECALHOS }); res.end(conteudo); return true; };
    if (nome === "") return mandar("text/html; charset=utf-8", this.html());
    if (nome === "canais.js") return mandar(TIPOS[".js"], `"use strict";\nconst CANAIS = ${JSON.stringify(this.nomes)};\n`);
    const tipo = TIPOS[path.extname(nome)];
    if (!tipo || !/^(?:icones\/)?[\w-]+\.\w+$/.test(nome)) return this.responder(res, 404, { erro: "Não existe." });
    const arquivo = [PROPRIOS, TELA].map((pasta) => path.join(pasta, nome)).find((a) => fs.existsSync(a));
    return arquivo ? mandar(tipo, fs.readFileSync(arquivo)) : this.responder(res, 404, { erro: "Não existe." });
  }

  html() {
    return fs.readFileSync(path.join(TELA, "index.html"), "utf8")
      .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n  <meta name="mobile-web-app-capable" content="yes">\n  <meta name="apple-mobile-web-app-capable" content="yes">\n  <link rel="manifest" href="manifesto.webmanifest">\n  <link rel="apple-touch-icon" href="icones/icone-192.png">')
      .replace('<link rel="stylesheet" href="style.css">', '<link rel="stylesheet" href="style.css">\n  <link rel="stylesheet" href="celular.css">')
      .replace('<script src="base.js" defer></script>', '<script src="canais.js" defer></script>\n  <script src="ponte.js" defer></script>\n  <script src="base.js" defer></script>')
      .replace("<body ", '<body class="no-telefone" ');
  }
}

module.exports = { Telefone, LivrosDeTelefone };
