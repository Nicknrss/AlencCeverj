// Confere o catálogo e atualiza data/versao.json.
// Roda no GitHub Actions (.github/workflows/conferir-catalogo.yml) e também no PC:
//   node ferramentas/conferir-catalogo.js            só confere (não muda nada)
//   node ferramentas/conferir-catalogo.js --corrigir confere, recalcula a unidade comércio,
//                                                    arruma a formatação e atualiza a versão
//
// O programa só baixa o catálogo quando o "sha256" do data/versao.json muda.
// Por isso, se o catálogo tiver um erro, este script falha, a versão não muda
// e os programas continuam com a última cópia boa.

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const catalogo = require("../programa/catalogo.js");

const PASTA_DATA = path.join(__dirname, "..", "data");
const ARQUIVO_CATALOGO = path.join(PASTA_DATA, "produtos_e_precos.json");
const ARQUIVO_VERSAO = path.join(PASTA_DATA, "versao.json");
const corrigir = process.argv.includes("--corrigir");

function falhar(mensagens) {
  console.error("\n❌ O catálogo tem problemas. Os programas vão continuar usando a última versão boa.\n");
  for (const mensagem of mensagens) console.error(`  - ${mensagem}`);
  process.exit(1);
}

const original = fs.readFileSync(ARQUIVO_CATALOGO, "utf8");
let dados;
try {
  dados = JSON.parse(original);
} catch (erro) {
  falhar([`O JSON está quebrado (vírgula ou aspas faltando?): ${erro.message}`]);
}

if (corrigir) {
  const mudancas = catalogo.corrigir(dados);
  for (const mudanca of mudancas) console.log(`🔧 ${mudanca}`);
}

const erros = catalogo.validar(dados);
if (erros.length > 0) falhar(erros);

const texto = catalogo.formatar(dados);
const sha256 = catalogo.sha256(Buffer.from(texto, "utf8"));
const ativos = dados.produtos.filter((p) => p.ativo).length;
console.log(`✅ ${dados.produtos.length} produtos conferidos (${ativos} ativos).`);

if (!corrigir) {
  if (texto !== original) console.log("ℹ️  A formatação vai ser arrumada quando rodar com --corrigir.");
  process.exit(0);
}

if (texto !== original) {
  fs.writeFileSync(ARQUIVO_CATALOGO, texto, "utf8");
  console.log("📝 data/produtos_e_precos.json atualizado.");
}

let versaoAtual = {};
try {
  versaoAtual = JSON.parse(fs.readFileSync(ARQUIVO_VERSAO, "utf8"));
} catch {
  // ainda não existe: vai ser criada agora
}
if (versaoAtual.sha256 === sha256) {
  console.log("Versão sem mudança.");
} else {
  const versao = {
    sha256,
    total_produtos: dados.produtos.length,
    atualizado_em: new Date().toISOString(),
  };
  fs.writeFileSync(ARQUIVO_VERSAO, `${JSON.stringify(versao, null, 2)}\n`, "utf8");
  console.log(`📝 data/versao.json atualizado (sha256 ${sha256.slice(0, 12)}…).`);
}
