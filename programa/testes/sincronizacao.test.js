// Testes da sincronização com o GitHub, usando um "GitHub de mentira" (servidor local) que imita
// o info/refs do git (último commit) e os arquivos raw de cada commit.
// Rodar: npm test (dentro da pasta programa)

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const catalogo = require("../catalogo.js");
const { Sincronizacao, commitDoRamo } = require("../sincronizacao.js");

function montarCatalogo(precoUnidade) {
  const dados = {
    produtos: [{
      codigo: "0001",
      nome: "Coca-Cola 2L",
      categoria: "Refrigerante",
      embalagem: { tipo: "Fardo", quantidade: 9 },
      ativo: true,
      precos: { unidade: precoUnidade, embalagem: 90, embalagem_comercio: 82, unidade_comercio: 9.11 },
    }],
  };
  const texto = catalogo.formatar(dados);
  return { texto, versao: catalogo.versaoDe(texto, dados) };
}

// GitHub de mentira: cada "publicar" vira um commit novo
async function githubDeMentira() {
  const commits = {};
  const github = { commits, atual: null, pedidos: [] };
  github.servidor = http.createServer((pedido, resposta) => {
    const url = pedido.url.split("?")[0];
    github.pedidos.push(url);
    if (url === "/repo.git/info/refs") {
      if (!github.atual) { resposta.writeHead(404); resposta.end(); return; }
      resposta.writeHead(200);
      resposta.end(`001e# service=git-upload-pack\n0000015a${github.atual} HEAD\0multi_ack symref=HEAD:refs/heads/main\n003f${github.atual} refs/heads/main\n0000`);
      return;
    }
    const achado = url.match(/^\/raw\/([0-9a-f]{40})\/data\/(.+)$/);
    const arquivo = achado && commits[achado[1]] && commits[achado[1]][achado[2]];
    if (arquivo === undefined || arquivo === null) { resposta.writeHead(404); resposta.end(); return; }
    resposta.writeHead(200);
    resposta.end(arquivo);
  });
  await new Promise((pronto) => github.servidor.listen(0, "127.0.0.1", pronto));
  const base = `http://127.0.0.1:${github.servidor.address().port}`;
  github.urls = { urlGit: `${base}/repo.git`, urlRaw: `${base}/raw` };
  github.publicar = (arquivos) => {
    const sha = crypto.randomBytes(20).toString("hex");
    commits[sha] = { ...(github.atual ? commits[github.atual] : {}), ...arquivos };
    github.atual = sha;
    return sha;
  };
  github.publicarCatalogo = ({ texto, versao }) =>
    github.publicar({ "produtos_e_precos.json": texto, "versao.json": JSON.stringify(versao) });
  return github;
}

function pastaTemporaria() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "alenc-teste-"));
}

test("lê o commit do ramo na resposta do info/refs do git", () => {
  const sha = "0da3ee1897cccaea8887156f6637c4477f49e2cc";
  const resposta = `001e# service=git-upload-pack\n0000015a${sha} HEAD\0multi_ack\n003f${sha} refs/heads/main\n0000`;
  assert.equal(commitDoRamo(resposta, "main"), sha);
  assert.equal(commitDoRamo(resposta, "outro"), null);
});

test("baixa do GitHub, salva cópia, pega preço novo e continua com a cópia sem internet", async () => {
  const github = await githubDeMentira();
  const pastaCopia = pastaTemporaria();
  const eventos = [];
  try {
    github.publicarCatalogo(montarCatalogo(12));
    const sinc = new Sincronizacao({
      ...github.urls, pastaCopia, pastaEmbutida: pastaTemporaria(),
      aoMudar: (estado, mudou) => eventos.push({ situacao: estado.situacao, mudou }),
    });

    // 1ª vez: baixa e guarda a cópia
    assert.equal((await sinc.conferir()).situacao, "atualizado");
    assert.equal(sinc.dados.produtos[0].precos.unidade, 12);
    assert.ok(fs.existsSync(path.join(pastaCopia, "produtos_e_precos.json")));

    // mesmo commit: só pergunta o commit, não baixa nenhum arquivo
    github.pedidos.length = 0;
    await sinc.conferir();
    assert.deepEqual(github.pedidos, ["/repo.git/info/refs"]);
    assert.deepEqual(eventos.map((e) => e.mudou), [true, false]);

    // commit novo que não mexe no catálogo (ex.: mudança no programa): baixa só o versao.json
    github.publicar({ "outro.txt": "x" });
    github.pedidos.length = 0;
    await sinc.conferir();
    assert.equal(github.pedidos.filter((p) => p.endsWith("produtos_e_precos.json")).length, 0);

    // preço mudou no GitHub: pega o novo na próxima conferência
    github.publicarCatalogo(montarCatalogo(13));
    await sinc.conferir();
    assert.equal(sinc.dados.produtos[0].precos.unidade, 13);

    // sem internet: avisa e continua com os preços
    github.servidor.close();
    assert.equal((await sinc.conferir()).situacao, "offline");
    assert.equal(sinc.dados.produtos[0].precos.unidade, 13);

    // programa aberto de novo, ainda sem internet: lê a cópia salva
    const outra = new Sincronizacao({ ...github.urls, pastaCopia, pastaEmbutida: pastaTemporaria() });
    assert.ok(outra.carregarCopia());
    assert.equal(outra.dados.produtos[0].precos.unidade, 13);
  } finally {
    github.servidor.close();
  }
});

test("catálogo com erro ou ainda sendo conferido pelo Actions não substitui a cópia boa", async () => {
  const github = await githubDeMentira();
  try {
    github.publicarCatalogo(montarCatalogo(12));
    const sinc = new Sincronizacao({ ...github.urls, pastaCopia: pastaTemporaria(), pastaEmbutida: pastaTemporaria() });
    await sinc.conferir();

    // alguém editou o catálogo no site, mas o Actions ainda não atualizou o versao.json:
    // para o programa, a versão oficial ainda é a antiga (não baixa um catálogo não conferido)
    github.publicar({ "produtos_e_precos.json": montarCatalogo(15).texto });
    await sinc.conferir();
    assert.equal(sinc.dados.produtos[0].precos.unidade, 12);

    // versao.json anunciando um catálogo que não bate com o arquivo: espera
    github.publicar({ "versao.json": JSON.stringify(montarCatalogo(16).versao) });
    assert.equal((await sinc.conferir()).situacao, "aguardando");
    assert.equal(sinc.dados.produtos[0].precos.unidade, 12);

    // o Actions terminou: agora pega
    github.publicarCatalogo(montarCatalogo(15));
    assert.equal((await sinc.conferir()).situacao, "atualizado");
    assert.equal(sinc.dados.produtos[0].precos.unidade, 15);

    // catálogo com preço inválido (e versao.json "batendo"): recusa
    const quebrado = montarCatalogo(12);
    quebrado.texto = quebrado.texto.replace('"unidade": 12', '"unidade": "doze"');
    quebrado.versao.sha256 = catalogo.sha256(Buffer.from(quebrado.texto));
    github.publicarCatalogo(quebrado);
    assert.equal((await sinc.conferir()).situacao, "erro");
    assert.equal(sinc.dados.produtos[0].precos.unidade, 15);
  } finally {
    github.servidor.close();
  }
});

test("mesmo com o catálogo igual ao que veio no programa, a 1ª conexão salva a cópia no computador", async () => {
  const github = await githubDeMentira();
  try {
    const publicado = montarCatalogo(12);
    github.publicarCatalogo(publicado);
    const embutida = pastaTemporaria();
    fs.writeFileSync(path.join(embutida, "produtos_e_precos.json"), publicado.texto);
    fs.writeFileSync(path.join(embutida, "versao.json"), JSON.stringify(publicado.versao));
    const pastaCopia = pastaTemporaria();
    const sinc = new Sincronizacao({ ...github.urls, pastaCopia, pastaEmbutida: embutida });
    sinc.carregarCopia();
    assert.equal(sinc.resumo().origem, "embutida");
    await sinc.conferir();
    assert.equal(sinc.resumo().origem, "github");
    assert.ok(fs.existsSync(path.join(pastaCopia, "produtos_e_precos.json")));
  } finally {
    github.servidor.close();
  }
});

test("catálogo enviado pelo próprio programa vale na hora", async () => {
  const github = await githubDeMentira();
  try {
    github.publicarCatalogo(montarCatalogo(12));
    const pastaCopia = pastaTemporaria();
    const sinc = new Sincronizacao({ ...github.urls, pastaCopia, pastaEmbutida: pastaTemporaria() });
    await sinc.conferir();
    const novo = montarCatalogo(20);
    const commit = github.publicarCatalogo(novo);
    sinc.aceitar(novo.texto, novo.versao, commit);
    assert.equal(sinc.dados.produtos[0].precos.unidade, 20);
    github.pedidos.length = 0;
    await sinc.conferir();
    assert.deepEqual(github.pedidos, ["/repo.git/info/refs"]);   // já estava em dia: nada a baixar
  } finally {
    github.servidor.close();
  }
});

test("1ª vez sem internet usa o catálogo que vem junto com o programa", async () => {
  const embutida = pastaTemporaria();
  const { texto, versao } = montarCatalogo(12);
  fs.writeFileSync(path.join(embutida, "produtos_e_precos.json"), texto);
  fs.writeFileSync(path.join(embutida, "versao.json"), JSON.stringify(versao));
  const sinc = new Sincronizacao({
    urlGit: "http://127.0.0.1:9/repo.git", urlRaw: "http://127.0.0.1:9/raw",
    pastaCopia: pastaTemporaria(), pastaEmbutida: embutida,
  });
  assert.ok(sinc.carregarCopia());
  assert.equal((await sinc.conferir()).situacao, "offline");
  assert.equal(sinc.resumo().origem, "embutida");
  assert.equal(sinc.dados.produtos.length, 1);
});
