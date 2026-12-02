// Testes do envio de produtos ao GitHub, com uma "API do GitHub de mentira" (servidor local)
// que guarda os commits na memória.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const catalogo = require("../catalogo.js");
const { EscritaGithub } = require("../github.js");

const PRODUTO = {
  codigo: "0001", nome: "Coca-Cola 2L", categoria: "Refrigerante", ativo: true,
  embalagem: { tipo: "Fardo", quantidade: 9 },
  precos: { unidade: 12, embalagem: 90, embalagem_comercio: 82, unidade_comercio: 9.11 },
};

async function apiDeMentira({ token = "github_pat_teste_1234567890abcdefghij", conflitos = 0, somenteLeitura = false } = {}) {
  const api = { arquivos: {}, commits: [], conflitos };
  const texto = catalogo.formatar({ produtos: [PRODUTO] });
  api.arquivos["data/produtos_e_precos.json"] = texto;
  api.head = "a".repeat(40);
  const arvores = {};
  api.servidor = http.createServer(async (pedido, resposta) => {
    let corpo = "";
    for await (const parte of pedido) corpo += parte;
    const dados = corpo ? JSON.parse(corpo) : null;
    const responder = (status, json, cru) => {
      resposta.writeHead(status, { "Content-Type": "application/json", Date: new Date("2026-12-02T12:00:00Z").toUTCString() });
      resposta.end(cru !== undefined ? cru : JSON.stringify(json));
    };
    if (pedido.headers.authorization !== `Bearer ${token}`) return responder(401, { message: "Bad credentials" });
    const url = pedido.url.replace("/repos/dono/repo", "");
    if (pedido.method === "GET" && url === "") return responder(200, { full_name: "dono/repo", permissions: { push: true } });
    if (pedido.method === "GET" && url === "/git/ref/heads/main") return responder(200, { object: { sha: api.head } });
    if (pedido.method === "GET" && url.startsWith("/git/commits/")) return responder(200, { tree: { sha: "t".repeat(40) } });
    if (pedido.method === "GET" && url.startsWith("/contents/data/produtos_e_precos.json")) return responder(200, null, api.arquivos["data/produtos_e_precos.json"]);
    // token que só lê (ex.: fine-grained de quem não é dono do repositório): o GitHub recusa qualquer gravação
    if (somenteLeitura && pedido.method !== "GET") return responder(403, { message: "Resource not accessible by personal access token" });
    if (pedido.method === "POST" && url === "/git/blobs") return responder(201, { sha: crypto.randomBytes(20).toString("hex") });
    if (pedido.method === "POST" && url === "/git/trees") {
      const sha = crypto.randomBytes(20).toString("hex");
      arvores[sha] = dados.tree;
      return responder(201, { sha });
    }
    if (pedido.method === "POST" && url === "/git/commits") {
      const sha = crypto.randomBytes(20).toString("hex");
      api.commits.push({ sha, message: dados.message, tree: arvores[dados.tree], parents: dados.parents });
      return responder(201, { sha, html_url: `https://github.com/dono/repo/commit/${sha}` });
    }
    if (pedido.method === "PATCH" && url === "/git/refs/heads/main") {
      if (api.conflitos > 0) {
        api.conflitos -= 1;
        api.head = "b".repeat(40);   // outra pessoa salvou antes
        return responder(422, { message: "Update is not a fast forward" });
      }
      const commit = api.commits.find((c) => c.sha === dados.sha);
      for (const arquivo of commit.tree) api.arquivos[arquivo.path] = arquivo.content;
      api.head = dados.sha;
      return responder(200, { object: { sha: dados.sha } });
    }
    return responder(404, { message: "Not Found" });
  });
  await new Promise((pronto) => api.servidor.listen(0, "127.0.0.1", pronto));
  api.base = `http://127.0.0.1:${api.servidor.address().port}`;
  api.token = token;
  return api;
}

function escrita(api, token = api.token) {
  return new EscritaGithub({ repositorio: "dono/repo", obterToken: () => token, apiBase: api.base });
}

test("cadastra produto novo num commit só, com o catálogo e o versao.json juntos", async () => {
  const api = await apiDeMentira();
  try {
    const resultado = await escrita(api).salvarProduto({
      codigo: "0002", nome: "  Heineken   Lata 350ml ", marca: "Heineken", categoria: "Cerveja Lata",
      codigo_barras: "7896045505432", embalagem: { tipo: "Fardo", quantidade: 12 },
      precos: { unidade: 6, embalagem: 60, embalagem_comercio: 55, unidade_comercio: 999 },
    }, { novo: true, autor: "Alencar" });

    assert.equal(api.commits.length, 1);
    assert.match(api.commits[0].message, /^Cadastra 0002 Heineken Lata 350ml \(por Alencar/);
    const dados = JSON.parse(api.arquivos["data/produtos_e_precos.json"]);
    assert.equal(dados.produtos.length, 2);
    assert.equal(dados.produtos[1].nome, "Heineken Lata 350ml");                 // espaços arrumados
    assert.equal(dados.produtos[1].precos.unidade_comercio, 4.58);               // recalculada: 55 ÷ 12
    const versao = JSON.parse(api.arquivos["data/versao.json"]);
    assert.equal(versao.sha256, catalogo.sha256(Buffer.from(api.arquivos["data/produtos_e_precos.json"])));
    assert.equal(versao.atualizado_em, "2026-12-02T12:00:00.000Z");              // horário do GitHub
    assert.deepEqual(catalogo.validar(JSON.parse(resultado.texto)), []);
  } finally {
    api.servidor.close();
  }
});

test("não cadastra código repetido nem altera produto que não existe", async () => {
  const api = await apiDeMentira();
  try {
    await assert.rejects(escrita(api).salvarProduto({ ...PRODUTO }, { novo: true }), /Já existe um produto com o código 0001/);
    await assert.rejects(escrita(api).salvarProduto({ ...PRODUTO, codigo: "0999" }, { novo: false }), /não existe mais/);
    await assert.rejects(escrita(api).salvarProduto({ ...PRODUTO, codigo: "0003", precos: { ...PRODUTO.precos, unidade: -1 } }, { novo: true }), /inválido/);
    assert.equal(api.commits.length, 0);
  } finally {
    api.servidor.close();
  }
});

test("se outra pessoa salvou no meio, refaz por cima da versão nova", async () => {
  const api = await apiDeMentira({ conflitos: 1 });
  try {
    await escrita(api).salvarProduto({ ...PRODUTO, precos: { ...PRODUTO.precos, unidade: 13 } }, { novo: false, autor: "Maria" });
    assert.equal(api.commits.length, 2);
    assert.equal(api.commits[1].parents[0], "b".repeat(40));
    assert.equal(JSON.parse(api.arquivos["data/produtos_e_precos.json"]).produtos[0].precos.unidade, 13);
  } finally {
    api.servidor.close();
  }
});

test("token errado ou faltando dá uma mensagem clara", async () => {
  const api = await apiDeMentira();
  try {
    await assert.rejects(escrita(api, "github_pat_errado_000000000000000000").testar(), /token do GitHub está errado/);
    await assert.rejects(escrita(api, null).testar(), /não está configurado/);
    assert.equal((await escrita(api).testar()).repositorio, "dono/repo");
  } finally {
    api.servidor.close();
  }
});

test("várias alterações (adicionar, editar, excluir) vão num commit só", async () => {
  const api = await apiDeMentira();
  try {
    await escrita(api).salvarAlteracoes([
      { acao: "adicionar", produto: { ...PRODUTO, codigo: "0002", nome: "Fanta 2L" } },
      { acao: "editar", produto: { ...PRODUTO, precos: { ...PRODUTO.precos, unidade: 13 } } },
    ], { autor: "Alencar" });
    await escrita(api).salvarAlteracoes([{ acao: "excluir", codigo: "0001" }], { autor: "Alencar" });
    assert.equal(api.commits.length, 2);
    assert.match(api.commits[0].message, /^Produtos: 1 cadastrado, 1 alterado/);
    assert.match(api.commits[1].message, /^Exclui 0001 Coca-Cola 2L/);
    const dados = JSON.parse(api.arquivos["data/produtos_e_precos.json"]);
    assert.deepEqual(dados.produtos.map((p) => p.codigo), ["0002"]);
    // tudo ou nada: uma alteração com erro não deixa nenhuma passar
    await assert.rejects(escrita(api).salvarAlteracoes([
      { acao: "adicionar", produto: { ...PRODUTO, codigo: "0003", nome: "Guaraná" } },
      { acao: "excluir", codigo: "0999" },
    ]), /não existe/);
    assert.equal(api.commits.length, 2);
  } finally {
    api.servidor.close();
  }
});

test("token que só lê: o teste do token já acusa (antes de tentar salvar) e explica a causa", async () => {
  const api = await apiDeMentira({ somenteLeitura: true });
  try {
    await assert.rejects(escrita(api).testar(), (erro) => {
      assert.match(erro.message, /não deixou este token gravar/);
      assert.match(erro.message, /NÃO é a dona do repositório/);
      assert.match(erro.message, /public_repo/);
      assert.match(erro.message, /Resource not accessible by personal access token/);
      return true;
    });
    await assert.rejects(escrita(api).salvarAlteracoes([{ acao: "editar", produto: { ...PRODUTO, precos: { ...PRODUTO.precos, unidade: 13 } } }]), /não deixou este token gravar/);
    assert.equal(api.commits.length, 0);
  } finally {
    api.servidor.close();
  }
});
