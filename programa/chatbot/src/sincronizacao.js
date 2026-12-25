// Mantém o catálogo do programa igual ao do GitHub, com uma cópia local para quando faltar internet.
// Não usa a API do GitHub: só o mesmo endereço que o "git" usa e os arquivos "raw".
//
// A cada conferência (de minuto em minuto, ao abrir, ao voltar para a janela e no botão "Conferir agora"):
//   1. pergunta ao GitHub qual é o último commit da main (github.com/<repo>.git/info/refs).
//      Esse endereço NÃO tem cache: a resposta é sempre a de agora;
//   2. se é o mesmo commit da última conferência, não baixa nada;
//   3. se mudou, baixa o data/versao.json DAQUELE commit (raw.githubusercontent.com/<repo>/<commit>/...).
//      Arquivo de um commit específico nunca muda, então o cache do GitHub não atrapalha;
//   4. se a impressão digital (sha256) é diferente da cópia local, baixa o catálogo do mesmo commit,
//      confere a impressão digital e as regras (catalogo.js) e só então troca a cópia local.
// Sem internet, ou com catálogo com erro, o programa continua com a última cópia boa.

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const catalogo = require("./regras-catalogo.js");

// Lê a resposta do info/refs (formato "pkt-line" do git) e acha o commit do ramo.
function commitDoRamo(texto, ramo) {
  const procurado = `refs/heads/${ramo}`;
  for (const linha of texto.split("\n")) {
    const achado = linha.match(/([0-9a-f]{40}) (refs\/heads\/[^\s\0]+)/);
    if (achado && achado[2] === procurado) return achado[1];
  }
  return null;
}

class Sincronizacao {
  constructor({ urlGit, urlRaw, ramo = "main", pastaCopia, pastaEmbutida, aoMudar }) {
    this.urlGit = urlGit.replace(/\/+$/, "");    // ex.: https://github.com/Nicknrss/AlencCeverj.git
    this.urlRaw = urlRaw.replace(/\/+$/, "");    // ex.: https://raw.githubusercontent.com/Nicknrss/AlencCeverj
    this.ramo = ramo;
    this.pastaCopia = pastaCopia;          // cópia local (atualizada a cada mudança)
    this.pastaEmbutida = pastaEmbutida;    // catálogo que vem junto com o programa (1ª vez sem internet)
    this.aoMudar = aoMudar || (() => {});
    this.dados = null;
    this.versao = null;
    this.commitConferido = null;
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

  // Catálogo que o próprio programa acabou de enviar ao GitHub: já vale, sem esperar a próxima conferência.
  aceitar(texto, versao, commit) {
    const bruto = Buffer.from(texto, "utf8");
    this.salvarCopia(bruto, versao);
    this.dados = JSON.parse(texto);
    this.versao = { ...versao, sha256: catalogo.sha256(bruto) };
    this.commitConferido = commit;
    this.estado.origem = "github";
    this.mudarEstado("atualizado", "Catálogo enviado ao GitHub.", true);
  }

  // ---------- GitHub ----------

  async baixar(url) {
    const resposta = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20000) });
    if (!resposta.ok) throw new Error(`GitHub respondeu ${resposta.status}`);
    return Buffer.from(await resposta.arrayBuffer());
  }

  async ultimoCommit() {
    const texto = (await this.baixar(`${this.urlGit}/info/refs?service=git-upload-pack`)).toString("latin1");
    const commit = commitDoRamo(texto, this.ramo);
    if (!commit) throw new Error(`o ramo "${this.ramo}" não existe no repositório`);
    return commit;
  }

  conferir() {
    // se já está conferindo, espera a mesma conferência em vez de começar outra
    if (!this.conferindo) this.conferindo = this.conferirAgora().finally(() => { this.conferindo = null; });
    return this.conferindo;
  }

  async conferirAgora() {
    let commit;
    let versaoRemota;
    try {
      commit = await this.ultimoCommit();
      if (commit === this.commitConferido) return this.mudarEstado("atualizado", "Os preços estão iguais aos do GitHub.");
      versaoRemota = JSON.parse((await this.baixar(`${this.urlRaw}/${commit}/data/versao.json`)).toString("utf8"));
    } catch (erro) {
      return this.mudarEstado("offline", `Sem conexão com o GitHub (${erro.message}). Usando a cópia salva no computador.`);
    }

    // Igual ao que já temos: não baixa de novo. Exceção: se o que temos é só o catálogo que veio
    // junto com o programa, baixa uma vez para ficar com a cópia salva no computador.
    if (this.versao && versaoRemota.sha256 === this.versao.sha256 && this.estado.origem !== "embutida") {
      this.commitConferido = commit;
      return this.mudarEstado("atualizado", "Os preços estão iguais aos do GitHub.");
    }

    let bruto;
    try {
      bruto = await this.baixar(`${this.urlRaw}/${commit}/data/produtos_e_precos.json`);
    } catch (erro) {
      return this.mudarEstado("offline", `Não consegui baixar o catálogo (${erro.message}).`);
    }
    if (catalogo.sha256(bruto) !== versaoRemota.sha256) {
      // alguém mudou o catálogo e o GitHub Actions ainda está atualizando o versao.json (leva ~1 minuto)
      return this.mudarEstado("aguardando", "Tem preço novo no GitHub sendo conferido. Confiro de novo em instantes.");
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
    this.commitConferido = commit;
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
      commit: this.commitConferido,
      totalProdutos: this.dados ? this.dados.produtos.length : 0,
    };
  }

  iniciar(intervaloMs) {
    this.carregarCopia();
    this.conferir();
    this.mudarIntervalo(intervaloMs);
  }

  mudarIntervalo(intervaloMs) {
    clearInterval(this.temporizador);
    this.temporizador = setInterval(() => this.conferir(), intervaloMs);
  }

  parar() {
    clearInterval(this.temporizador);
  }
}

module.exports = { Sincronizacao, commitDoRamo };
