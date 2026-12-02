// Testes da sincronização com o GitHub, usando um "GitHub de mentira" (servidor local).
// Rodar: npm test (dentro da pasta programa)

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const catalogo = require("../catalogo.js");
const { Sincronizacao } = require("../sincronizacao.js");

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
  return { texto, versao: { sha256: catalogo.sha256(Buffer.from(texto)), total_produtos: 1, atualizado_em: new Date().toISOString() } };
}

// GitHub de mentira: responde o que estiver em "arquivos"
async function githubDeMentira() {
  const arquivos = {};
  const servidor = http.createServer((pedido, resposta) => {
    const nome = pedido.url.split("?")[0].slice(1);
    if (!(nome in arquivos)) { resposta.writeHead(404); resposta.end(); return; }
    resposta.writeHead(200);
    resposta.end(arquivos[nome]);
  });
  await new Promise((pronto) => servidor.listen(0, "127.0.0.1", pronto));
  return { arquivos, servidor, url: `http://127.0.0.1:${servidor.address().port}` };
}

function publicar(arquivos, { texto, versao }) {
  arquivos["produtos_e_precos.json"] = texto;
  arquivos["versao.json"] = JSON.stringify(versao);
}

function pastaTemporaria() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "alenc-teste-"));
}

test("baixa do GitHub, salva cópia, pega preço novo e continua com a cópia sem internet", async () => {
  const github = await githubDeMentira();
  const pastaCopia = pastaTemporaria();
  const eventos = [];
  try {
    publicar(github.arquivos, montarCatalogo(12));
    const sinc = new Sincronizacao({
      urlBase: github.url, pastaCopia, pastaEmbutida: pastaTemporaria(),
      aoMudar: (estado, mudou) => eventos.push({ situacao: estado.situacao, mudou }),
    });

    // 1ª vez: baixa e guarda a cópia
    assert.equal((await sinc.conferir()).situacao, "atualizado");
    assert.equal(sinc.dados.produtos[0].precos.unidade, 12);
    assert.ok(fs.existsSync(path.join(pastaCopia, "produtos_e_precos.json")));

    // nada mudou: não baixa de novo
    await sinc.conferir();
    assert.deepEqual(eventos.map((e) => e.mudou), [true, false]);

    // preço mudou no GitHub: pega o novo
    publicar(github.arquivos, montarCatalogo(13));
    await sinc.conferir();
    assert.equal(sinc.dados.produtos[0].precos.unidade, 13);

    // sem internet: avisa e continua com os preços
    github.servidor.close();
    assert.equal((await sinc.conferir()).situacao, "offline");
    assert.equal(sinc.dados.produtos[0].precos.unidade, 13);

    // programa aberto de novo, ainda sem internet: lê a cópia salva
    const outra = new Sincronizacao({ urlBase: github.url, pastaCopia, pastaEmbutida: pastaTemporaria() });
    assert.ok(outra.carregarCopia());
    assert.equal(outra.dados.produtos[0].precos.unidade, 13);
  } finally {
    github.servidor.close();
  }
});

test("catálogo com erro ou ainda chegando no GitHub não substitui a cópia boa", async () => {
  const github = await githubDeMentira();
  try {
    publicar(github.arquivos, montarCatalogo(12));
    const sinc = new Sincronizacao({ urlBase: github.url, pastaCopia: pastaTemporaria(), pastaEmbutida: pastaTemporaria() });
    await sinc.conferir();

    // versão nova anunciada, mas o arquivo do catálogo ainda é o velho (o GitHub demora uns minutos)
    github.arquivos["versao.json"] = JSON.stringify(montarCatalogo(15).versao);
    assert.equal((await sinc.conferir()).situacao, "aguardando");
    assert.equal(sinc.dados.produtos[0].precos.unidade, 12);

    // catálogo com preço inválido
    const quebrado = montarCatalogo(12);
    quebrado.texto = quebrado.texto.replace('"unidade": 12', '"unidade": "doze"');
    quebrado.versao.sha256 = catalogo.sha256(Buffer.from(quebrado.texto));
    publicar(github.arquivos, quebrado);
    assert.equal((await sinc.conferir()).situacao, "erro");
    assert.equal(sinc.dados.produtos[0].precos.unidade, 12);
  } finally {
    github.servidor.close();
  }
});

test("mesmo com o catálogo igual ao que veio no programa, a 1ª conexão salva a cópia no computador", async () => {
  const github = await githubDeMentira();
  try {
    const publicado = montarCatalogo(12);
    publicar(github.arquivos, publicado);
    const embutida = pastaTemporaria();
    fs.writeFileSync(path.join(embutida, "produtos_e_precos.json"), publicado.texto);
    fs.writeFileSync(path.join(embutida, "versao.json"), JSON.stringify(publicado.versao));
    const pastaCopia = pastaTemporaria();
    const sinc = new Sincronizacao({ urlBase: github.url, pastaCopia, pastaEmbutida: embutida });
    sinc.carregarCopia();
    assert.equal(sinc.resumo().origem, "embutida");
    await sinc.conferir();
    assert.equal(sinc.resumo().origem, "github");
    assert.ok(fs.existsSync(path.join(pastaCopia, "produtos_e_precos.json")));
  } finally {
    github.servidor.close();
  }
});

test("1ª vez sem internet usa o catálogo que vem junto com o programa", async () => {
  const embutida = pastaTemporaria();
  const { texto, versao } = montarCatalogo(12);
  fs.writeFileSync(path.join(embutida, "produtos_e_precos.json"), texto);
  fs.writeFileSync(path.join(embutida, "versao.json"), JSON.stringify(versao));
  const sinc = new Sincronizacao({ urlBase: "http://127.0.0.1:9", pastaCopia: pastaTemporaria(), pastaEmbutida: embutida });
  assert.ok(sinc.carregarCopia());
  assert.equal((await sinc.conferir()).situacao, "offline");
  assert.equal(sinc.resumo().origem, "embutida");
  assert.equal(sinc.dados.produtos.length, 1);
});
