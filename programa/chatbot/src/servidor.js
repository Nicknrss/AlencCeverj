// O painel (celular e computador), o webhook da Meta e a ligação com o programa de orçamentos.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const LeitorLista = require("./leitor-lista.js");
const O = require("./orcamento.js");
const { RAIZ, temaDaLoja } = require("./loja.js");
const { notaDoPedido, notaDoDia } = require("./pdf.js");

const PUBLICO = path.join(__dirname, "..", "publico");
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const SEGURANCA = {
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'",
  "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
};
const MB = 1024 * 1024;

class Recusado extends Error {
  constructor(codigo, mensagem) { super(mensagem); this.codigo = codigo; }
}

function lerCorpo(req, maximo) {
  return new Promise((resolver, rejeitar) => {
    const partes = [];
    let total = 0;
    req.on("data", (p) => {
      total += p.length;
      if (total > maximo) { rejeitar(new Recusado(413, "Arquivo grande demais.")); req.destroy(); return; }
      partes.push(p);
    });
    req.on("end", () => resolver(Buffer.concat(partes)));
    req.on("error", rejeitar);
  });
}

function criarServidor(robo) {
  const { banco, acesso, atendimento, catalogo, opcoes, loja } = robo;
  const ouvintes = new Set();

  const avisar = (id) => { for (const res of ouvintes) res.write(`data: ${JSON.stringify({ id: id || null })}\n\n`); };
  const batida = setInterval(() => { for (const res of ouvintes) res.write(": oi\n\n"); }, 25000);
  batida.unref();

  const estatico = fs.readdirSync(PUBLICO, { recursive: true }).map((n) => `/${n.replaceAll("\\", "/")}`).filter((n) => TIPOS[path.extname(n)]);
  const arquivos = new Map(estatico.map((n) => [n, path.join(PUBLICO, n)]));
  arquivos.set("/", path.join(PUBLICO, "index.html"));

  // o que é só desta loja: ícones em lojas/<nome>/ e cores no JSON
  const pastaLoja = path.join(RAIZ, "lojas", loja.id);
  if (fs.existsSync(pastaLoja)) for (const n of fs.readdirSync(pastaLoja)) if (arquivos.has(`/icones/${n}`)) arquivos.set(`/icones/${n}`, path.join(pastaLoja, n));
  const tema = temaDaLoja(loja);

  // frases prontas para quem atende: as respostas da loja e as frases da equipe
  function frases() {
    const o = opcoes.obter();
    const respostas = [["Horário", o.respostaHorario], ["Onde fica", o.respostaEndereco], ["Entrega", o.respostaEntrega], ["Pagamento", o.respostaPagamento]];
    return [...o.frasesProntas.split("\n").map((t) => ({ titulo: "", texto: t.trim() })), ...respostas.map(([titulo, texto]) => ({ titulo, texto: texto.trim() }))].filter((f) => f.texto);
  }

  function conversaCompleta(id) {
    const c = banco.conversa(id);
    if (!c) throw new Recusado(404, "Conversa não encontrada.");
    const estado = atendimento.estadoDe(c);
    const cliente = atendimento.clientes.de(c);
    const conta = O.calcular(estado.itens, catalogo);
    const pedido = estado.pedidoId ? banco.pedido(estado.pedidoId) : null;
    return {
      ...c, soAudio: banco.soAudio(id), nome: cliente ? cliente.nome : c.nome, cliente, entrega: estado.entrega, completo: estado.completo, estado: undefined, etapa: estado.etapa, naoAchei: estado.naoAchei,
      itens: conta.linhas.map((l) => ({ ...l, modalidades: modalidadesDe(catalogo.produto(l.codigo), c.comercio) })), total: conta.total,
      pedido: pedido && pedido.situacao === "aguardando" ? pedido : null, vendaRegistrada: atendimento.vendas.registradaHaPouco(id), motivos: atendimento.vendas.motivos, mensagens: banco.mensagens(id),
    };
  }

  function modalidadesDe(produto, comercio) {
    return produto.precos.filter((p) => !p.oculto && p.valor_centavos !== null && (comercio || !p.modalidade.endsWith("COMERCIO")))
      .map((p) => ({ modalidade: p.modalidade, nome: p.nome, valor_centavos: p.valor_centavos }));
  }

  const diaDe = (url) => robo.caixa.relatorio(url.searchParams.get("dia") || "");

  // rotas do painel: [método, caminho, só dono?, função(corpo, partes, usuário, url)]
  const ROTAS = [
    ["GET", /^\/api\/eu$/, false, (_b, _p, eu) => ({ ...eu, loja: loja.nome })],
    ["GET", /^\/api\/conversas$/, false, () => banco.listarConversas().map((c) => { const cliente = atendimento.clientes.de(c); return cliente ? { ...c, nome: cliente.nome, cadastrado: true } : c; })],
    ["GET", /^\/api\/conversas\/([^/]+)$/, false, (_b, [id]) => conversaCompleta(id)],
    ["POST", /^\/api\/conversas\/([^/]+)\/lida$/, false, (_b, [id]) => { banco.mudarConversa(id, { nao_lidas: 0 }); avisar(null); }],
    ["POST", /^\/api\/conversas\/([^/]+)\/mensagem$/, false, (b, [id], eu) => atendimento.escrever(id, b.texto, eu.nome)],
    ["POST", /^\/api\/conversas\/([^/]+)\/modo$/, false, (b, [id], eu) => atendimento.mudarModo(id, b.modo, eu.nome)],
    ["POST", /^\/api\/conversas\/([^/]+)\/resolver$/, false, (b, [id], eu) => atendimento.resolver(id, eu.nome, b)],
    ["POST", /^\/api\/conversas\/([^/]+)\/comercio$/, false, (b, [id]) => atendimento.marcarComercio(id, b.comercio)],
    ["POST", /^\/api\/conversas\/([^/]+)\/itens$/, false, (b, [id]) => atendimento.salvarItens(id, b.itens)],
    ["POST", /^\/api\/conversas\/([^/]+)\/orcamento$/, false, (_b, [id], eu) => atendimento.enviarOrcamento(id, eu.nome)],
    ["GET", /^\/api\/pedidos$/, false, () => banco.listarPedidos()],
    ["POST", /^\/api\/pedidos\/(\d+)\/aprovar$/, false, (b, [id], eu) => atendimento.aprovar(Number(id), { quem: eu.nome, taxa: b.taxa })],
    ["POST", /^\/api\/pedidos\/(\d+)\/corrigir$/, false, (_b, [id], eu) => atendimento.corrigir(Number(id), { quem: eu.nome })],
    ["POST", /^\/api\/pedidos\/(\d+)\/recusar$/, false, (b, [id], eu) => atendimento.recusar(Number(id), { quem: eu.nome, motivo: b.motivo })],
    ["GET", /^\/api\/produtos$/, false, (_b, _p, _eu, url) => LeitorLista.buscar(catalogo.produtos, (url.searchParams.get("q") || "").slice(0, 100), 20)
      .map(({ produto }) => ({ codigo: produto.codigo, nome: produto.nome, modalidades: modalidadesDe(produto, url.searchParams.get("comercio") === "1") }))],
    ["POST", /^\/api\/conversas\/([^/]+)\/cliente$/, false, (b, [id]) => { const c = atendimento.clientes.salvar(atendimento.exigirConversa(id), b); avisar(id); return c; }],
    ["GET", /^\/api\/clientes$/, false, () => atendimento.clientes.listar()],
    ["POST", /^\/api\/clientes$/, false, (b) => { const c = atendimento.clientes.salvar({ telefone: b.telefone }, b); avisar(null); return c; }],
    ["POST", /^\/api\/clientes\/([^/]+)\/mudar$/, false, (b, [chave]) => { const c = atendimento.clientes.mudar(chave, b); avisar(null); return c; }],
    ["POST", /^\/api\/clientes\/([^/]+)\/remover$/, true, (_b, [chave]) => { atendimento.clientes.remover(chave); avisar(null); }],
    ["GET", /^\/api\/frases$/, false, () => frases()],
    ["GET", /^\/api\/situacao$/, false, () => robo.situacao()],
    ["GET", /^\/api\/celular$/, false, () => robo.enderecos()],
    ["POST", /^\/api\/audio\/instalar$/, true, (b) => robo.instalarAudio(b.qual)],
    ["GET", /^\/api\/opcoes$/, true, () => ({ ...opcoes.obter(), chavePrograma: acesso.chavePrograma() })],
    ["POST", /^\/api\/opcoes$/, true, async (b) => { const antes = opcoes.obter().canal; const novas = opcoes.salvar(b); if (novas.canal !== antes) await robo.trocarCanal(); avisar(null); return novas; }],
    ["POST", /^\/api\/whatsapp\/desconectar$/, true, () => robo.desconectar()],
    ["GET", /^\/api\/relatorio$/, true, (_b, _p, _eu, url) => atendimento.vendas.relatorio(Number(url.searchParams.get("de")), Number(url.searchParams.get("ate")))],
    // a loja toda, para o dono ver de qualquer lugar: pedidos de um dia e fechamentos do caixa
    ["GET", /^\/api\/loja\/dia$/, true, (_b, _p, _eu, url) => diaDe(url)],
    ["GET", /^\/api\/loja\/dias$/, true, () => robo.caixa.listarDias()],
    ["GET", /^\/api\/loja\/nota\/([\w-]{8,80})$/, true, (_b, [uid]) => { const linha = robo.caixa.um(uid); if (!linha) throw new Recusado(404, "Pedido não encontrado."); return notaDoPedido(linha, { nomeLoja: loja.nome }); }],
    ["GET", /^\/api\/loja\/dia\.pdf$/, true, (_b, _p, _eu, url) => notaDoDia(diaDe(url), { nomeLoja: loja.nome })],
    ["GET", /^\/api\/loja\/fechamentos$/, true, () => robo.caixa.listarFechamentos()],
    ["GET", /^\/api\/loja\/fechamentos\/([\w-]{8,80})$/, true, (_b, [uid]) => { const achado = robo.caixa.fechamento(uid); if (!achado) throw new Recusado(404, "Fechamento não encontrado."); return achado; }],
    ["GET", /^\/api\/usuarios$/, true, () => acesso.listar()],
    ["POST", /^\/api\/usuarios$/, true, (b) => acesso.criar(b)],
    ["POST", /^\/api\/usuarios\/(\d+)\/remover$/, true, (_b, [id], eu) => acesso.remover(Number(id), eu.id)],
    ["POST", /^\/api\/teste$/, true, (b) => robo.simular(b)],
  ];

  const cookieDe = (req) => (String(req.headers.cookie || "").match(/(?:^|; )sessao=([\w-]+)/) || [])[1];

  function responder(res, codigo, dados, cabecalhos = {}) {
    res.writeHead(codigo, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...SEGURANCA, ...cabecalhos });
    res.end(JSON.stringify(dados ?? { ok: true }));
  }

  function cookie(req, token, duracao) {
    const https = req.socket.encrypted || req.headers["x-forwarded-proto"] === "https";
    return { "Set-Cookie": `sessao=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(duracao / 1000)}${https ? "; Secure" : ""}` };
  }

  async function atender(req, res) {
    const url = new URL(req.url, "http://painel");
    const caminho = url.pathname;

    // o programa da loja põe aqui as telas dele para o telefone (/loja/)
    if (robo.anexo && (await robo.anexo(req, res, url))) return undefined;
    if (caminho === "/webhook") return webhook(req, res, url);
    if (caminho.startsWith("/programa/")) return programa(req, res, caminho);
    if (caminho === "/tema.css" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": TIPOS[".css"], "Cache-Control": "no-cache", ...SEGURANCA });
      return res.end(tema);
    }
    if (!caminho.startsWith("/api/")) {
      const arquivo = arquivos.get(caminho);
      if (!arquivo || req.method !== "GET") throw new Recusado(404, "Página não encontrada.");
      res.writeHead(200, { "Content-Type": TIPOS[path.extname(arquivo)], "Cache-Control": "no-cache", ...SEGURANCA });
      return res.end(fs.readFileSync(arquivo));
    }

    let corpo = {};
    if (req.method === "POST") {
      // só JSON: um formulário de outro site não consegue mandar comando no lugar do atendente
      if (!/^application\/json\b/.test(req.headers["content-type"] || "")) throw new Recusado(415, "Envie JSON.");
      const bruto = await lerCorpo(req, caminho === "/api/teste" ? 12 * MB : MB);
      try { corpo = JSON.parse(bruto.toString("utf8") || "{}"); } catch { throw new Recusado(400, "JSON inválido."); }
      if (!corpo || typeof corpo !== "object") throw new Recusado(400, "JSON inválido.");
    }
    const token = cookieDe(req);
    if (caminho === "/api/inicio") return responder(res, 200, { loja: loja.nome, primeiroAcesso: Boolean(acesso.codigoInicial) });
    if (req.method === "POST" && (caminho === "/api/entrar" || caminho === "/api/primeiro-acesso")) {
      const sessao = caminho === "/api/entrar" ? acesso.entrar(corpo) : acesso.primeiroAcesso(corpo);
      return responder(res, 200, { ok: true }, cookie(req, sessao.token, sessao.duracao));
    }
    const eu = acesso.quem(token);
    if (!eu) throw new Recusado(401, "Entre com seu nome e senha.");
    if (req.method === "POST" && caminho === "/api/sair") { acesso.sair(token); return responder(res, 200, null, cookie(req, "x", 0)); }
    if (caminho === "/api/eventos") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
      res.write(": oi\n\n");
      ouvintes.add(res);
      return res.on("close", () => ouvintes.delete(res));
    }
    for (const [metodo, regra, soDono, funcao] of ROTAS) {
      const achou = req.method === metodo && caminho.match(regra);
      if (!achou) continue;
      if (soDono && eu.papel !== "dono") throw new Recusado(403, "Só o dono pode mexer aqui.");
      const saida = await funcao(corpo, achou.slice(1).map(decodeURIComponent), eu, url);
      if (!saida || !Buffer.isBuffer(saida.bytes)) return responder(res, 200, saida);
      res.writeHead(200, { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${saida.nome}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      return res.end(saida.bytes);
    }
    throw new Recusado(404, "Não existe.");
  }

  async function webhook(req, res, url) {
    const canal = robo.canalOficial();
    if (!canal) throw new Recusado(404, "A API oficial não está ligada.");
    if (req.method === "GET") {
      const desafio = canal.verificar(url.searchParams);
      if (desafio === null) throw new Recusado(403, "Verificação errada.");
      res.writeHead(200, { "Content-Type": "text/plain", "X-Content-Type-Options": "nosniff" });
      return res.end(desafio);
    }
    const bruto = await lerCorpo(req, 4 * MB);
    if (!canal.assinaturaValida(bruto, req.headers["x-hub-signature-256"])) throw new Recusado(401, "Assinatura inválida.");
    const corpo = JSON.parse(bruto.toString("utf8"));
    responder(res, 200);     // a Meta espera resposta rápida; o trabalho continua depois
    return canal.processar(corpo).catch((e) => console.error(`Webhook: ${e.message}`));
  }

  // O programa de orçamentos (Televendas) busca aqui os pedidos aprovados.
  async function programa(req, res, caminho) {
    if (!acesso.chaveValida(req.headers.authorization)) throw new Recusado(401, "Chave do robô inválida.");
    if (req.method === "GET" && caminho === "/programa/pedidos") return responder(res, 200, { loja: loja.nome, pedidos: banco.pedidosParaPrograma() });
    if (req.method === "POST" && (caminho === "/programa/entrar" || caminho === "/programa/sair")) {
      const corpo = await corpoDoPrograma(req);
      if (caminho === "/programa/sair") { acesso.sair(String(corpo.token || "")); return responder(res, 200); }
      return responder(res, 200, acesso.entrarPeloPrograma(corpo));
    }
    if (caminho === "/programa/funcionarios") {
      if (req.method === "GET") return responder(res, 200, await robo.funcionarios.ler());
      if (req.method !== "POST") throw new Recusado(404, "Não existe.");
      const nova = await robo.funcionarios.salvar(await corpoDoPrograma(req));
      if (!nova) throw new Recusado(409, "O cadastro mudou em outro computador.");
      return responder(res, 200, nova);
    }
    if (caminho === "/programa/estoque" || caminho.startsWith("/programa/estoque/")) return estoque(req, res, caminho);
    if (caminho === "/programa/caixa" || caminho.startsWith("/programa/caixa/")) return filaDoCaixa(req, res, caminho);
    const achou = req.method === "POST" && caminho.match(/^\/programa\/pedidos\/(\d+)\/recebido$/);
    if (!achou) throw new Recusado(404, "Não existe.");
    const marcou = banco.marcarNoPrograma(Number(achou[1]));
    if (!marcou) throw new Recusado(409, "Este pedido não está liberado.");
    avisar(null);
    return responder(res, 200);
  }

  async function corpoDoPrograma(req) {
    let corpo;
    try { corpo = JSON.parse((await lerCorpo(req, MB)).toString("utf8")); } catch (erro) { if (erro.codigo) throw erro; throw new Recusado(400, "Pedido inválido."); }
    if (!corpo || typeof corpo !== "object") throw new Recusado(400, "Pedido inválido.");
    return corpo;
  }

  async function estoque(req, res, caminho) {
    if (req.method === "GET" && caminho === "/programa/estoque") return responder(res, 200, { itens: robo.estoque.listar() });
    const historico = req.method === "GET" && caminho.match(/^\/programa\/estoque\/movimentos(?:\/([^/]{1,60}))?$/);
    if (historico) return responder(res, 200, { movimentos: robo.estoque.movimentos(historico[1] ? decodeURIComponent(historico[1]) : null) });
    if (req.method !== "POST") throw new Recusado(404, "Não existe.");
    if (caminho === "/programa/estoque") return responder(res, 200, robo.estoque.movimentar(await corpoDoPrograma(req)));
    if (caminho === "/programa/estoque/minimo") return responder(res, 200, robo.estoque.definirMinimo(await corpoDoPrograma(req)));
    throw new Recusado(404, "Não existe.");
  }

  // Fila do caixa, dividida entre os computadores da loja.
  async function filaDoCaixa(req, res, caminho) {
    if (req.method === "GET" && caminho === "/programa/caixa") return responder(res, 200, robo.caixa.listar());
    const dia = req.method === "GET" && caminho.match(/^\/programa\/caixa\/dia\/(\d{4}-\d{2}-\d{2})$/);
    if (dia) return responder(res, 200, { relatorio: robo.caixa.relatorio(dia[1]) });
    if (req.method === "GET" && caminho === "/programa/caixa/dias") return responder(res, 200, { dias: robo.caixa.listarDias() });
    const pedido = req.method === "GET" && caminho.match(/^\/programa\/caixa\/pedido\/([\w-]{8,80})$/);
    if (pedido) {
      const linha = robo.caixa.um(pedido[1]);
      if (!linha) throw new Recusado(410, "Pedido não encontrado.");
      return responder(res, 200, { linha });
    }
    if (req.method === "GET" && caminho === "/programa/caixa/fechamentos") return responder(res, 200, { fechamentos: robo.caixa.listarFechamentos() });
    const um = req.method === "GET" && caminho.match(/^\/programa\/caixa\/fechamentos\/([\w-]{8,80})$/);
    if (um) {
      const fechamento = robo.caixa.fechamento(um[1]);
      if (!fechamento) throw new Recusado(404, "Não existe.");
      return responder(res, 200, { fechamento });
    }
    if (req.method !== "POST") throw new Recusado(404, "Não existe.");
    const corpo = await corpoDoPrograma(req);
    if (caminho === "/programa/caixa") { robo.caixa.guardar(corpo || {}); return responder(res, 200); }
    if (caminho === "/programa/caixa/fechamentos") { robo.caixa.guardarFechamento(corpo); return responder(res, 200); }
    const achou = caminho.match(/^\/programa\/caixa\/([\w-]{8,80})\/(decidir|separar|corrigir|entrega)$/);
    if (!achou) throw new Recusado(404, "Não existe.");
    if (achou[2] === "entrega") {
      if (!robo.caixa.anotarEntrega(achou[1], corpo.entrega)) throw new Recusado(409, "Este pedido não está na loja.");
      return responder(res, 200);
    }
    if (achou[2] === "corrigir") {
      if (!robo.caixa.corrigir(achou[1], corpo.dados, corpo.versao)) throw new Recusado(409, "Este orçamento já foi recebido, saiu da fila ou mudou.");
      return responder(res, 200);
    }
    const versao = Number.isInteger(corpo.versao) ? corpo.versao : null;
    if (achou[2] === "separar") {
      if (!robo.caixa.separar(achou[1], corpo.separacao, versao, typeof corpo.soSe === "string" ? corpo.soSe : null)) throw new Recusado(409, "Este pedido foi cancelado ou mudou.");
      return responder(res, 200);
    }
    if (!robo.caixa.decidir(achou[1], corpo.situacao, corpo.recebimento, versao)) throw new Recusado(409, "Este orçamento já foi recebido ou saiu da fila.");
    return responder(res, 200);
  }

  const servidor = http.createServer((req, res) => {
    atender(req, res).catch((erro) => {
      if (res.headersSent) { res.end(); return; }
      responder(res, erro.codigo || 400, { erro: erro.message });
    });
  });
  servidor.avisar = avisar;
  servidor.on("close", () => { clearInterval(batida); for (const r of ouvintes) r.end(); });
  return servidor;
}

module.exports = { criarServidor };
