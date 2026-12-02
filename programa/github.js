// Envia mudanças do catálogo (cadastro de produtos) para o GitHub.
//
// LER o catálogo não usa a API (ver sincronizacao.js). GRAVAR precisa: o GitHub só aceita
// mudanças de quem prova que tem permissão, e isso é feito com um token (senha de acesso)
// configurado pelo proprietário em Configurações → GitHub.
//
// Cada produto salvo vira UM commit com os dois arquivos juntos:
//   data/produtos_e_precos.json  e  data/versao.json
// Assim os outros programas pegam a mudança na próxima conferência (até 1 minuto), sem esperar o Actions.
// Se duas pessoas salvarem ao mesmo tempo, o GitHub recusa a segunda; aqui ela é refeita por cima da primeira.

"use strict";

const catalogo = require("./catalogo.js");

const ARQUIVO_CATALOGO = "data/produtos_e_precos.json";
const ARQUIVO_VERSAO = "data/versao.json";

class ErroGithub extends Error {
  constructor(mensagem, status) {
    super(mensagem);
    this.status = status;
  }
}

// "Cadastra 0689 Água Crystal" (uma alteração) ou "Produtos: 2 cadastrados, 1 excluído" + lista (várias)
function mensagemDoCommit({ adicionados, editados, excluidos }, autor) {
  const quem = autor ? ` (por ${autor}, pelo programa)` : "";
  const todas = [...adicionados.map((p) => `Cadastra ${p}`), ...editados.map((p) => `Altera ${p}`), ...excluidos.map((p) => `Exclui ${p}`)];
  if (todas.length === 1) return `${todas[0]}${quem}`;
  const partes = [];
  if (adicionados.length) partes.push(`${adicionados.length} cadastrado${adicionados.length > 1 ? "s" : ""}`);
  if (editados.length) partes.push(`${editados.length} alterado${editados.length > 1 ? "s" : ""}`);
  if (excluidos.length) partes.push(`${excluidos.length} excluído${excluidos.length > 1 ? "s" : ""}`);
  return `Produtos: ${partes.join(", ")}${quem}\n\n${todas.map((t) => `- ${t}`).join("\n")}`;
}

class EscritaGithub {
  constructor({ repositorio, ramo = "main", obterToken, apiBase = "https://api.github.com" }) {
    this.repositorio = repositorio;
    this.ramo = ramo;
    this.obterToken = obterToken;
    this.apiBase = apiBase.replace(/\/+$/, "");
  }

  async pedir(metodo, caminho, corpo, { cru = false } = {}) {
    const token = this.obterToken();
    if (!token) throw new ErroGithub("O token do GitHub não está configurado (Configurações → GitHub).", 0);
    let resposta;
    try {
      resposta = await fetch(`${this.apiBase}/repos/${this.repositorio}${caminho}`, {
        method: metodo,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: cru ? "application/vnd.github.raw+json" : "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "AlencCeverj-Orcamentos",
          ...(corpo ? { "Content-Type": "application/json" } : {}),
        },
        body: corpo ? JSON.stringify(corpo) : undefined,
        signal: AbortSignal.timeout(30000),
      });
    } catch (erro) {
      throw new ErroGithub(`Sem conexão com o GitHub (${erro.message}).`, 0);
    }
    if (!resposta.ok) {
      let detalhe = "";
      try { detalhe = (await resposta.json()).message || ""; } catch { detalhe = ""; }
      const semPermissao = `O GitHub não deixou este token gravar em ${this.repositorio}. Causas comuns: `
        + `(1) token "fine-grained" criado numa conta que NÃO é a dona do repositório — esse tipo só grava em repositórios da própria conta; `
        + `(2) a permissão "Contents" ficou "Read-only". Solução: a conta ${this.repositorio.split("/")[0]} gera um fine-grained com Contents: Read and write `
        + `ou um colaborador gera um token "classic" com a permissão public_repo.`;
      const explicacao = {
        401: "O token do GitHub está errado ou venceu. Gere outro e configure de novo.",
        403: /rate limit/i.test(detalhe) ? "O GitHub limitou os pedidos por agora. Tente de novo em alguns minutos." : semPermissao,
        404: (metodo === "GET" && caminho === "") ? "O token não enxerga este repositório (confira o repositório escolhido ao criar o token)." : semPermissao,
        422: `O GitHub recusou a alteração: ${detalhe || "conflito"}.`,
      }[resposta.status];
      throw new ErroGithub(explicacao ? `${explicacao}${detalhe && resposta.status !== 422 ? ` [GitHub: ${detalhe}]` : ""}` : `O GitHub recusou (${resposta.status}): ${detalhe.slice(0, 200)}`, resposta.status);
    }
    const servidorAgora = resposta.headers.get("date");
    const dados = cru ? await resposta.text() : await resposta.json();
    return { dados, servidorAgora: servidorAgora ? new Date(servidorAgora) : new Date() };
  }

  // Confere se o token funciona DE VERDADE para gravar.
  // Só ler o repositório não basta: ele é público, então qualquer token lê. Por isso o teste cria um
  // "blob" (um pedacinho de arquivo solto, que não entra em nenhum commit e o GitHub descarta sozinho):
  // isso só funciona com permissão de escrita, e não muda nada no repositório.
  async testar() {
    const { dados } = await this.pedir("GET", "");
    await this.pedir("POST", "/git/blobs", { content: "teste de permissão do programa de orçamentos", encoding: "utf-8" });
    return { repositorio: dados.full_name, podeGravar: true };
  }

  // Salva um produto só (atalho para salvarAlteracoes).
  async salvarProduto(entrada, { novo, autor }) {
    const resultado = await this.salvarAlteracoes([{ acao: novo ? "adicionar" : "editar", produto: entrada }], { autor });
    const codigo = String(entrada.codigo).trim();
    return { ...resultado, produto: JSON.parse(resultado.texto).produtos.find((p) => p.codigo === codigo) };
  }

  // Salva várias alterações (adicionar / editar / excluir) num commit só e devolve o catálogo novo.
  async salvarAlteracoes(alteracoes, { autor } = {}) {
    let ultimoErro;
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
      const { dados: ref, servidorAgora } = await this.pedir("GET", `/git/ref/heads/${this.ramo}`);
      const commitAtual = ref.object.sha;
      const { dados: commit } = await this.pedir("GET", `/git/commits/${commitAtual}`);
      const { dados: textoAtual } = await this.pedir("GET", `/contents/${ARQUIVO_CATALOGO}?ref=${commitAtual}`, null, { cru: true });

      const dados = JSON.parse(textoAtual);
      const resumo = catalogo.aplicarAlteracoes(dados, alteracoes);   // confere tudo; erro = não envia nada
      const texto = catalogo.formatar(dados);
      // horário do GitHub (e não do PC), para a versão nunca "voltar no tempo" se o relógio do PC estiver errado
      const versao = catalogo.versaoDe(texto, dados, servidorAgora);

      const { dados: arvore } = await this.pedir("POST", "/git/trees", {
        base_tree: commit.tree.sha,
        tree: [
          { path: ARQUIVO_CATALOGO, mode: "100644", type: "blob", content: texto },
          { path: ARQUIVO_VERSAO, mode: "100644", type: "blob", content: `${JSON.stringify(versao, null, 2)}\n` },
        ],
      });
      const { dados: novoCommit } = await this.pedir("POST", "/git/commits", {
        message: mensagemDoCommit(resumo, autor),
        tree: arvore.sha,
        parents: [commitAtual],
      });
      try {
        await this.pedir("PATCH", `/git/refs/heads/${this.ramo}`, { sha: novoCommit.sha, force: false });
        return { resumo, texto, versao, commit: novoCommit.sha, url: novoCommit.html_url };
      } catch (erro) {
        // 422 = outra pessoa salvou no meio do caminho: refaz por cima da versão nova
        if (erro.status !== 422) throw erro;
        ultimoErro = erro;
      }
    }
    throw new ErroGithub(`Não consegui salvar: o catálogo mudou várias vezes seguidas no GitHub. Tente de novo. (${ultimoErro.message})`, 409);
  }
}

module.exports = { EscritaGithub, ErroGithub };
