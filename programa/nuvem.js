// O GitHub no lugar do servidor da loja, enquanto não há um endereço na internet.
//
// Os dados ficam num repositório PRIVADO (nunca no AlencCeverj, que é público). Se ele deixar de ser privado,
// o programa se recusa a gravar.
//   funcionarios.json          a lista de funcionários, a mesma em todos os computadores (funcionarios.js)
//   relatorios/AAAA-MM-DD.json o relatório de cada dia; o de hoje é reenviado quando muda
//   fechamentos/<uid>.json     os fechamentos de caixa
//   dias.json, fechamentos.json  as listas que a Área do dono mostra
//   loja.json                  qual computador manda os relatórios (só um, para outro não apagar os da loja)
// Quem manda os relatórios é o computador do chatbot, que tem os pedidos da loja toda.
// Cada computador ligado usa um token do GitHub que só enxerga esse repositório.

"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const { conferir } = require("./chatbot/src/funcionarios.js");

const VAZIA = { lista: null, versao: 0, usuarios: [] };
const GUARDA_POR = 10000;                 // vários computadores da loja perguntam pelo mesmo caminho
const POR_VEZ = 40;                       // arquivos enviados de cada vez
const resumo = (texto) => crypto.createHash("sha256").update(texto).digest("hex");

class Nuvem {
  // obterToken(): string ou null; arquivoEnviados: o que este computador já mandou
  constructor({ repositorio, obterToken, arquivoEnviados, computador = "", apiBase = "https://api.github.com" }) {
    Object.assign(this, { repositorio, obterToken, arquivoEnviados, computador, apiBase });
    this.esquecer();
  }

  esquecer() { this.ultima = null; this.lidaEm = 0; this.etag = null; this.erro = ""; this.outroManda = ""; this.enviando = null; }

  ligada() { return Boolean(this.obterToken()); }

  async pedir(metodo, caminho, { corpo, token = this.obterToken(), cabecalhos = {}, aceitar = [] } = {}) {
    if (!token) throw new Error("Este computador não está ligado ao GitHub da loja.");
    let r;
    try {
      r = await fetch(`${this.apiBase}/repos/${this.repositorio}${caminho}`, {
        method: metodo,
        headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "AlencCeverj-Orcamentos", ...cabecalhos },
        body: corpo ? JSON.stringify(corpo) : undefined,
        signal: AbortSignal.timeout(20000),
      });
    } catch { throw new Error("Sem conexão com o GitHub."); }
    if (r.ok || aceitar.includes(r.status)) return { status: r.status, etag: r.headers.get("etag"), dados: r.ok ? await r.json() : null };
    const limite = r.status === 429 || r.headers.get("x-ratelimit-remaining") === "0";
    throw new Error(limite ? "O GitHub pediu para esperar alguns minutos." : r.status === 401 ? "O token do GitHub está errado ou venceu. Gere outro e ligue de novo."
      : r.status === 403 || r.status === 404 ? `O token não tem acesso a ${this.repositorio}, ou falta a permissão "Contents: Read and write".` : `O GitHub não respondeu direito (${r.status}).`);
  }

  async exigirPrivado(token) {
    const { dados } = await this.pedir("GET", "", { token });
    if (dados.private !== true) throw new Error(`O repositório ${this.repositorio} está público. Deixe privado no GitHub: aqui vão os dados da loja.`);
  }

  // o token serve? (lê, é privado e consegue gravar; o "blob" solto não muda nada no repositório)
  async testar(token) {
    await this.exigirPrivado(token);
    await this.pedir("POST", "/git/blobs", { token, corpo: { content: "teste", encoding: "utf-8" } });
  }

  // null = o arquivo ainda não existe
  async ler(caminho) {
    const r = await this.pedir("GET", `/contents/${caminho}`, { aceitar: [404] });
    if (r.status === 404) { await this.exigirPrivado(); return null; }         // token sem acesso também dá 404: aqui aparece
    let { content, encoding } = r.dados;
    if (encoding !== "base64") ({ content } = (await this.pedir("GET", `/git/blobs/${r.dados.sha}`)).dados);     // mais de 1 MB
    return { sha: r.dados.sha, etag: r.etag, dados: JSON.parse(Buffer.from(content, "base64").toString("utf8")) };
  }

  // sha: o arquivo que esta gravação substitui. false = alguém gravou antes.
  async gravar(caminho, dados, sha, mensagem) {
    await this.exigirPrivado();
    const corpo = { message: mensagem, content: Buffer.from(`${JSON.stringify(dados, null, 1)}\n`).toString("base64"), ...(sha ? { sha } : {}) };
    return (await this.pedir("PUT", `/contents/${caminho}`, { corpo, aceitar: [409, 422] })).status < 300;
  }

  // ---------- funcionários (o mesmo combinado do computador do chatbot: ver chatbot/src/funcionarios.js) ----------

  async funcionarios() {
    if (this.ultima && Date.now() - this.lidaEm < GUARDA_POR) return this.ultima;
    if (this.ultima && this.etag) {
      const r = await this.pedir("GET", "/contents/funcionarios.json", { cabecalhos: { "If-None-Match": this.etag }, aceitar: [304, 404] });
      if (r.status === 304) { this.lidaEm = Date.now(); return this.ultima; }
    }
    return (await this.lerFuncionarios()).atual;
  }

  async lerFuncionarios() {
    const arquivo = await this.ler("funcionarios.json");
    let atual = arquivo ? arquivo.dados : VAZIA;
    if (arquivo) {
      conferir(atual.usuarios);
      if (typeof atual.lista !== "string" || !Number.isInteger(atual.versao)) throw new Error("O cadastro no GitHub está com defeito.");
    }
    // logo depois de gravar, o GitHub às vezes ainda devolve o arquivo anterior
    if (this.ultima && (!arquivo || (this.ultima.lista === atual.lista && this.ultima.versao > atual.versao))) return { atual: this.ultima, sha: null };
    this.ultima = atual;
    this.etag = arquivo && arquivo.etag;
    this.lidaEm = Date.now();
    return { atual, sha: arquivo && arquivo.sha };
  }

  async salvarFuncionarios({ base, usuarios }) {
    conferir(usuarios);
    const { atual, sha } = await this.lerFuncionarios();
    if (atual.versao !== base || (atual.versao && !sha)) return null;
    const nova = { lista: atual.lista || crypto.randomUUID(), versao: base + 1 };
    if (!(await this.gravar("funcionarios.json", { ...nova, usuarios }, sha, "Cadastro de funcionários"))) return null;
    this.ultima = { ...nova, usuarios };
    this.etag = null;
    this.lidaEm = Date.now();
    return nova;
  }

  // ---------- relatórios: a loja manda, o dono lê de casa ----------

  enviados() { try { return JSON.parse(fs.readFileSync(this.arquivoEnviados, "utf8")); } catch { return {}; } }

  // robo: o computador do chatbot. hoje: AAAA-MM-DD
  enviarRelatorios(robo, hoje) {
    this.enviando = this.enviando || this.mandar(robo, hoje).then(() => { this.erro = ""; }, (erro) => { this.erro = erro.message; throw erro; }).finally(() => { this.enviando = null; });
    return this.enviando;
  }

  // o primeiro computador do chatbot a mandar fica sendo o da loja; trocar é uma escolha do dono (assumir)
  async conferirQuemManda(enviados) {
    if (!enviados.id) enviados.id = crypto.randomUUID();
    const loja = await this.ler("loja.json");
    this.outroManda = loja && loja.dados.id !== enviados.id && enviados.assumir !== true ? loja.dados.computador || "outro computador" : "";
    if (this.outroManda) throw new Error(`Os relatórios da loja já são enviados por ${this.outroManda}.`);
    if (!loja || loja.dados.id !== enviados.id) {
      if (!(await this.gravar("loja.json", { id: enviados.id, computador: this.computador }, loja && loja.sha, "Computador que manda os relatórios"))) throw new Error("O GitHub mudou agora. Tento de novo já já.");
    }
    delete enviados.assumir;
    fs.writeFileSync(this.arquivoEnviados, JSON.stringify(enviados));
  }

  // este computador passa a mandar os relatórios no lugar do outro
  assumir() { fs.writeFileSync(this.arquivoEnviados, JSON.stringify({ assumir: true })); }

  async mandar(robo, hoje) {
    if (!this.ligada()) return;
    const enviados = this.enviados();
    await this.conferirQuemManda(enviados);
    let vagas = POR_VEZ;
    const mandar = async (caminho, dados, mensagem) => {
      const marca = resumo(JSON.stringify([this.repositorio, dados]));
      if (enviados[caminho] === marca) return true;
      if (vagas <= 0) return false;
      vagas -= 1;
      const antes = await this.ler(caminho);
      if (!(await this.gravar(caminho, { enviado_em: new Date().toISOString(), dados }, antes && antes.sha, mensagem))) return false;     // tenta na próxima
      enviados[caminho] = marca;
      fs.writeFileSync(this.arquivoEnviados, JSON.stringify(enviados));
      return true;
    };
    const dias = await robo.diasFechados();
    await mandar(`relatorios/${hoje}.json`, await robo.relatorioDoDia(hoje), `Relatório de ${hoje}`);
    for (const [i, { dia }] of dias.entries()) {
      // os últimos dias ainda podem receber algo atrasado; os mais velhos não mudam
      if (i >= 3 && enviados[`fechado ${dia}`]) continue;
      if (await mandar(`relatorios/${dia}.json`, await robo.relatorioDoDia(dia), `Relatório de ${dia}`)) enviados[`fechado ${dia}`] = true;
    }
    await mandar("dias.json", dias, "Dias fechados");
    const fechamentos = await robo.fechamentos();
    for (const { uid } of fechamentos) if (/^[\w-]+$/.test(uid) && !enviados[`fechamentos/${uid}.json`]) await mandar(`fechamentos/${uid}.json`, await robo.fechamento(uid), "Fechamento de caixa");
    await mandar("fechamentos.json", fechamentos, "Fechamentos de caixa");
    fs.writeFileSync(this.arquivoEnviados, JSON.stringify(enviados));
  }

  async relatorio(dia) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error("Escolha o dia.");
    const arquivo = await this.ler(`relatorios/${dia}.json`);
    return arquivo && { ...arquivo.dados.dados, enviado_em: arquivo.dados.enviado_em };
  }

  async lista(nome) { const arquivo = await this.ler(`${nome}.json`); return arquivo ? arquivo.dados.dados : []; }

  async fechamento(uid) {
    if (!/^[\w-]+$/.test(uid)) throw new Error("Fechamento inválido.");
    const arquivo = await this.ler(`fechamentos/${uid}.json`);
    if (!arquivo) throw new Error("Este fechamento ainda não chegou ao GitHub.");
    return arquivo.dados.dados;
  }
}

module.exports = { Nuvem };
