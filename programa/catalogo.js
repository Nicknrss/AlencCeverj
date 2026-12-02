// Regras do catálogo (data/produtos_e_precos.json).
// Este arquivo é usado em dois lugares, para as regras nunca ficarem diferentes:
//   - pelo programa, antes de aceitar um catálogo baixado do GitHub;
//   - pelo GitHub Actions (ferramentas/conferir-catalogo.js), toda vez que o catálogo muda.

"use strict";

const crypto = require("node:crypto");

// Ordem em que os preços aparecem na tela e chave de cada um no JSON.
const MODALIDADES = [
  ["UNIDADE_NORMAL", "unidade"],
  ["EMBALAGEM_NORMAL", "embalagem"],
  ["EMBALAGEM_COMERCIO", "embalagem_comercio"],
  ["UNIDADE_COMERCIO", "unidade_comercio"],
];
const CHAVES_PRECO = MODALIDADES.map(([, chave]) => chave);

function sha256(conteudo) {
  return crypto.createHash("sha256").update(conteudo).digest("hex");
}

function paraCentavos(reais) {
  return reais === null ? null : Math.round(reais * 100);
}

// Unidade comércio = fardo comércio ÷ quantidade, arredondando 0,5 centavo para cima
// (mesma regra do sistema antigo: ROUND_HALF_UP).
function unidadeComercio(embalagemComercioReais, quantidade) {
  const centavos = paraCentavos(embalagemComercioReais);
  return Math.floor((2 * centavos + quantidade) / (2 * quantidade)) / 100;
}

// Qual deveria ser a unidade comércio de um produto vendido em embalagem.
// Só existe se o produto também vende a unidade normal (regra da Coca KS, código 0024).
function unidadeComercioEsperada(produto) {
  const { unidade, embalagem_comercio: embalagemComercio } = produto.precos;
  if (unidade === null || embalagemComercio === null) return null;
  return unidadeComercio(embalagemComercio, produto.embalagem.quantidade);
}

function ePreco(valor) {
  return typeof valor === "number" && Number.isFinite(valor) && valor > 0
    && Math.abs(valor * 100 - Math.round(valor * 100)) < 1e-6;
}

// Confere o catálogo inteiro. Devolve a lista de problemas (vazia = tudo certo).
function validar(dados) {
  const erros = [];
  if (!dados || typeof dados !== "object" || !Array.isArray(dados.produtos)) {
    return ['O arquivo precisa ter a lista "produtos".'];
  }
  if (dados.produtos.length === 0) erros.push("A lista de produtos está vazia.");

  const codigos = new Set();
  dados.produtos.forEach((p, i) => {
    const onde = `Produto ${i + 1}${p && p.codigo ? ` (código ${p.codigo})` : ""}`;
    if (!p || typeof p !== "object") { erros.push(`${onde}: não é um produto.`); return; }

    if (typeof p.codigo !== "string" || p.codigo.trim() === "") erros.push(`${onde}: falta o "codigo".`);
    else if (codigos.has(p.codigo)) erros.push(`${onde}: código repetido.`);
    else codigos.add(p.codigo);

    if (typeof p.nome !== "string" || p.nome.trim() === "") erros.push(`${onde}: falta o "nome".`);
    if (typeof p.categoria !== "string" || p.categoria.trim() === "") erros.push(`${onde}: falta a "categoria".`);
    if (typeof p.ativo !== "boolean") erros.push(`${onde}: "ativo" precisa ser true ou false.`);

    const temEmbalagem = p.embalagem !== null;
    if (temEmbalagem) {
      const e = p.embalagem;
      if (!e || typeof e !== "object" || typeof e.tipo !== "string" || e.tipo.trim() === ""
        || !Number.isInteger(e.quantidade) || e.quantidade < 2) {
        erros.push(`${onde}: "embalagem" precisa ser null (vendido só por unidade) ou {"tipo": "Fardo", "quantidade": 12} com quantidade 2 ou mais.`);
        return;
      }
    }

    const precos = p.precos;
    if (!precos || typeof precos !== "object") { erros.push(`${onde}: falta "precos".`); return; }
    for (const chave of CHAVES_PRECO) {
      if (!(chave in precos)) erros.push(`${onde}: falta o preço "${chave}" (use null se não vende).`);
      else if (precos[chave] !== null && !ePreco(precos[chave])) {
        erros.push(`${onde}: preço "${chave}" inválido (${JSON.stringify(precos[chave])}). Use número com ponto, ex.: 12.5`);
      }
    }
    for (const chave of Object.keys(precos)) {
      if (!CHAVES_PRECO.includes(chave)) erros.push(`${onde}: preço desconhecido "${chave}".`);
    }
    if (CHAVES_PRECO.every((chave) => precos[chave] === null || precos[chave] === undefined)) {
      erros.push(`${onde}: não tem nenhum preço.`);
    }
    if (!temEmbalagem && (precos.embalagem != null || precos.embalagem_comercio != null)) {
      erros.push(`${onde}: vendido só por unidade, então "embalagem" e "embalagem_comercio" precisam ser null.`);
    }
    if (temEmbalagem && CHAVES_PRECO.every((chave) => chave in precos)) {
      const esperada = unidadeComercioEsperada(p);
      if (precos.unidade_comercio !== esperada) {
        erros.push(`${onde}: "unidade_comercio" devia ser ${esperada} (é calculada: embalagem_comercio ÷ ${p.embalagem.quantidade}).`);
      }
    }
  });
  return erros;
}

// Recalcula a unidade comércio dos produtos vendidos em embalagem.
// Assim, quem edita o preço do fardo no GitHub não precisa fazer a conta.
function corrigir(dados) {
  const mudancas = [];
  for (const p of dados.produtos || []) {
    if (!p || !p.embalagem || !p.precos || !Number.isInteger(p.embalagem.quantidade) || p.embalagem.quantidade < 2) continue;
    const precoOuNull = (valor) => valor === null || ePreco(valor);
    if (!precoOuNull(p.precos.unidade) || !precoOuNull(p.precos.embalagem_comercio)) continue;
    const esperada = unidadeComercioEsperada(p);
    if (p.precos.unidade_comercio !== esperada) {
      mudancas.push(`${p.codigo} ${p.nome}: unidade_comercio ${p.precos.unidade_comercio} → ${esperada}`);
      p.precos.unidade_comercio = esperada;
    }
  }
  return mudancas;
}

function formatar(dados) {
  return `${JSON.stringify(dados, null, 2)}\n`;
}

module.exports = { MODALIDADES, CHAVES_PRECO, sha256, paraCentavos, unidadeComercio, validar, corrigir, formatar };
