// Mantém o catálogo do programa igual ao do GitHub, com uma cópia local para quando faltar internet.
//
// Como funciona (a cada X minutos, ao abrir o programa e no botão "Conferir agora"):
//   1. baixa o data/versao.json (arquivo pequeno, com o "sha256" = impressão digital do catálogo);
//   2. se o sha256 é o mesmo da cópia local, não baixa nada;
//   3. se mudou, baixa o data/produtos_e_precos.json, confere se a impressão digital bate
//      e se o catálogo passa nas regras (catalogo.js) — só então troca a cópia local.
// Sem internet ou com catálogo com erro, o programa continua com a última cópia boa.

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const catalogo = require("./catalogo.js");

class Sincronizacao {
  constructor({ urlBase, pastaCopia, pastaEmbutida, aoMudar }) {
    this.urlBase = urlBase.replace(/\/+$/, "");
    this.pastaCopia = pastaCopia;          // cópia local (atualizada a cada mudança)
    this.pastaEmbutida = pastaEmbutida;    // catálogo que vem junto com o programa (1ª vez sem internet)
    this.aoMudar = aoMudar || (() => {});
    this.dados = null;
    this.versao = null;
    this.estado = { situacao: "iniciando", origem: null, conferidoEm: null, mensagem: "" };
    this.conferindo = null;
    this.temporizador = null;
  }

  // ---------- cópia local ----------

  lerPasta(pasta) {
    try {
      const bruto = fs.readFileSync(path.join(pasta, "produtos_e_precos.json"));
      const versao = JSON.parse(fs.readFileSync(path.join(pasta, "versao.json"), "utf8"));
      const dados = JSON.parse(bruto.toString("utf8"));
      if (catalogo.validar(dados).length > 0) return null;
      return { dados, versao: { ...versao, sha256: catalogo.sha256(bruto) } };
    } catch {
      return null;
    }
  }

  carregarCopia() {
    const copia = this.lerPasta(this.pastaCopia);
    const embutida = this.lerPasta(this.pastaEmbutida);
    // usa a mais nova (a embutida pode ser mais nova logo depois de instalar uma versão nova do programa)
    const escolhida = [copia, embutida]
      .filter(Boolean)
      .sort((a, b) => String(b.versao.atualizado_em).localeCompare(String(a.versao.atualizado_em)))[0];
    if (!escolhida) return false;
    this.dados = escolhida.dados;
    this.versao = escolhida.versao;
    this.estado = { ...this.estado, origem: escolhida === copia ? "copia" : "embutida" };
    return true;
  }

  salvarCopia(bruto, versao) {
    fs.mkdirSync(this.pastaCopia, { recursive: true });
    // grava em arquivo temporário e depois renomeia: se o PC desligar no meio, a cópia antiga continua inteira
    const gravar = (nome, conteudo) => {
      const destino = path.join(this.pastaCopia, nome);
      fs.writeFileSync(`${destino}.tmp`, conteudo);
      fs.renameSync(`${destino}.tmp`, destino);
    };
    gravar("produtos_e_precos.json", bruto);
    gravar("versao.json", `${JSON.stringify(versao, null, 2)}\n`);
  }

  // ---------- GitHub ----------

  async baixar(nome) {
    // ?t= e no-store: pede sempre a versão nova, sem cache do caminho
    const resposta = await fetch(`${this.urlBase}/${nome}?t=${Date.now()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    if (!resposta.ok) throw new Error(`GitHub respondeu ${resposta.status} para ${nome}`);
    return Buffer.from(await resposta.arrayBuffer());
  }

  conferir() {
    // se já está conferindo, espera a mesma conferência em vez de começar outra
    if (!this.conferindo) this.conferindo = this.conferirAgora().finally(() => { this.conferindo = null; });
    return this.conferindo;
  }

  async conferirAgora() {
    let versaoRemota;
    try {
      versaoRemota = JSON.parse((await this.baixar("versao.json")).toString("utf8"));
    } catch (erro) {
      return this.mudarEstado("offline", `Sem conexão com o GitHub (${erro.message}). Usando a cópia salva no computador.`);
    }

    // Igual ao que já temos: não baixa de novo. Exceção: se o que temos é só o catálogo que veio
    // junto com o programa, baixa uma vez para ficar com a cópia salva no computador.
    if (this.versao && versaoRemota.sha256 === this.versao.sha256 && this.estado.origem !== "embutida") {
      return this.mudarEstado("atualizado", "Os preços estão iguais aos do GitHub.");
    }

    let bruto;
    try {
      bruto = await this.baixar("produtos_e_precos.json");
    } catch (erro) {
      return this.mudarEstado("offline", `Não consegui baixar o catálogo (${erro.message}).`);
    }
    if (catalogo.sha256(bruto) !== versaoRemota.sha256) {
      // o GitHub ainda está espalhando a versão nova; na próxima conferência vem certo
      return this.mudarEstado("aguardando", "Tem preço novo no GitHub chegando. Confiro de novo em instantes.");
    }

    let dados;
    try {
      dados = JSON.parse(bruto.toString("utf8"));
    } catch {
      return this.mudarEstado("erro", "O catálogo no GitHub está com o JSON quebrado. Continuo com a última cópia boa.");
    }
    const erros = catalogo.validar(dados);
    if (erros.length > 0) {
      return this.mudarEstado("erro", `O catálogo no GitHub tem ${erros.length} erro(s): ${erros[0]} Continuo com a última cópia boa.`);
    }

    this.salvarCopia(bruto, versaoRemota);
    const primeiraVez = this.dados === null;
    this.dados = dados;
    this.versao = versaoRemota;
    this.estado.origem = "github";
    return this.mudarEstado("atualizado", primeiraVez ? "Preços baixados do GitHub." : "Preços novos baixados do GitHub.", true);
  }

  mudarEstado(situacao, mensagem, catalogoMudou = false) {
    this.estado = { ...this.estado, situacao, mensagem, conferidoEm: new Date().toISOString() };
    this.aoMudar(this.resumo(), catalogoMudou);
    return this.resumo();
  }

  resumo() {
    return {
      ...this.estado,
      versao: this.versao,
      totalProdutos: this.dados ? this.dados.produtos.length : 0,
    };
  }

  iniciar(intervaloMs) {
    this.carregarCopia();
    this.conferir();
    this.temporizador = setInterval(() => this.conferir(), intervaloMs);
  }

  parar() {
    clearInterval(this.temporizador);
  }
}

module.exports = { Sincronizacao };
