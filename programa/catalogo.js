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
const CAMPOS_OPCIONAIS = ["marca", "volume", "codigo_barras", "observacao"];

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

// Todos os códigos de barras de um produto: o principal e os outros (sabores ou lotes que têm o mesmo cadastro e preço).
function codigosDeBarrasDe(p) {
  return [p.codigo_barras, ...(Array.isArray(p.outros_codigos) ? p.outros_codigos : [])].filter(Boolean);
}

// Confere o catálogo inteiro. Devolve a lista de problemas (vazia = tudo certo).
function validar(dados) {
  const erros = [];
  if (!dados || typeof dados !== "object" || !Array.isArray(dados.produtos)) {
    return ['O arquivo precisa ter a lista "produtos".'];
  }
  if (dados.produtos.length === 0) erros.push("A lista de produtos está vazia.");

  const codigos = new Set();
  const codigosDeBarras = new Set();
  dados.produtos.forEach((p, i) => {
    const onde = `Produto ${i + 1}${p && p.codigo ? ` (código ${p.codigo})` : ""}`;
    if (!p || typeof p !== "object") { erros.push(`${onde}: não é um produto.`); return; }

    if (typeof p.codigo !== "string" || p.codigo.trim() === "") erros.push(`${onde}: falta o "codigo".`);
    else if (codigos.has(p.codigo)) erros.push(`${onde}: código repetido.`);
    else codigos.add(p.codigo);

    if (typeof p.nome !== "string" || p.nome.trim() === "") erros.push(`${onde}: falta o "nome".`);
    if (typeof p.categoria !== "string" || p.categoria.trim() === "") erros.push(`${onde}: falta a "categoria".`);
    if (typeof p.ativo !== "boolean") erros.push(`${onde}: "ativo" precisa ser true ou false.`);

    // campos opcionais do cadastro detalhado
    for (const campo of CAMPOS_OPCIONAIS) {
      if (campo in p && (typeof p[campo] !== "string" || p[campo].trim() === "")) {
        erros.push(`${onde}: "${campo}" precisa ser um texto (ou não aparecer).`);
      }
    }
    if ("outros_codigos" in p && (!Array.isArray(p.outros_codigos) || !p.outros_codigos.length || !p.codigo_barras)) erros.push(`${onde}: "outros_codigos" precisa ser uma lista, com o primeiro código em "codigo_barras".`);
    for (const barras of codigosDeBarrasDe(p)) {
      if (!/^\d{8,14}$/.test(barras)) erros.push(`${onde}: código de barras precisa ter de 8 a 14 números.`);
      else if (codigosDeBarras.has(barras)) erros.push(`${onde}: código de barras ${barras} repetido.`);
      else codigosDeBarras.add(barras);
    }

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

// Próximo código livre: maior código numérico + 1, com 4 dígitos (0688 → 0689).
function proximoCodigo(dados) {
  const maior = dados.produtos.reduce((m, p) => (/^\d+$/.test(p.codigo) ? Math.max(m, Number(p.codigo)) : m), 0);
  return String(maior + 1).padStart(4, "0");
}

// Monta um produto do cadastro do programa no formato do JSON (sempre na mesma ordem de campos,
// sem campos opcionais vazios). Não confere nada: quem confere é validar().
function normalizarProduto(entrada) {
  const texto = (valor) => (typeof valor === "string" ? valor.trim().replace(/\s+/g, " ") : "");
  const preco = (valor) => (valor === null || valor === undefined || valor === "" ? null : Number(valor));
  const produto = { codigo: texto(entrada.codigo), nome: texto(entrada.nome) };
  if (texto(entrada.marca)) produto.marca = texto(entrada.marca);
  produto.categoria = texto(entrada.categoria);
  if (texto(entrada.volume)) produto.volume = texto(entrada.volume);
  const barras = [...new Set(codigosDeBarrasDe(entrada).map((c) => texto(c).replace(/\D/g, "")).filter(Boolean))];
  if (barras.length) [produto.codigo_barras] = barras;
  if (barras.length > 1) produto.outros_codigos = barras.slice(1);
  produto.embalagem = entrada.embalagem
    ? { tipo: texto(entrada.embalagem.tipo), quantidade: Number(entrada.embalagem.quantidade) }
    : null;
  produto.ativo = entrada.ativo !== false;
  const p = entrada.precos || {};
  produto.precos = {
    unidade: preco(p.unidade),
    embalagem: produto.embalagem ? preco(p.embalagem) : null,
    embalagem_comercio: produto.embalagem ? preco(p.embalagem_comercio) : null,
    unidade_comercio: preco(p.unidade_comercio),
  };
  if (texto(entrada.observacao)) produto.observacao = texto(entrada.observacao);
  return produto;
}

// Coloca (ou troca) um produto no catálogo. "novo" evita apagar outro produto sem querer.
// Só muda "dados" se o catálogo inteiro continuar válido (erro = nada muda).
function aplicarProduto(dados, entrada, { novo }) {
  const produto = normalizarProduto(entrada);
  const copia = structuredClone(dados);
  const posicao = copia.produtos.findIndex((p) => p.codigo === produto.codigo);
  if (novo && posicao >= 0) throw new Error(`Já existe um produto com o código ${produto.codigo}. Use outro código.`);
  if (!novo && posicao < 0) throw new Error(`O produto ${produto.codigo} não existe mais no catálogo do GitHub.`);
  if (novo) {
    copia.produtos.push(produto);
    copia.produtos.sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));
  } else {
    copia.produtos[posicao] = produto;
  }
  corrigir(copia);
  const erros = validar(copia);
  if (erros.length > 0) throw new Error(erros.join(" "));
  dados.produtos = copia.produtos;
  return copia.produtos.find((p) => p.codigo === produto.codigo);
}

// Aplica várias alterações de uma vez (o "rascunho" da aba Produtos):
//   [{ acao: "adicionar", produto }, { acao: "editar", produto }, { acao: "excluir", codigo }]
// Tudo ou nada: se qualquer uma der erro, "dados" não muda. Devolve um resumo para a mensagem do commit.
function aplicarAlteracoes(dados, alteracoes) {
  if (!Array.isArray(alteracoes) || alteracoes.length === 0) throw new Error("Nenhuma alteração para salvar.");
  const copia = structuredClone(dados);
  const resumo = { adicionados: [], editados: [], excluidos: [] };
  for (const alteracao of alteracoes) {
    if (alteracao.acao === "excluir") {
      const posicao = copia.produtos.findIndex((p) => p.codigo === alteracao.codigo);
      if (posicao < 0) throw new Error(`O produto ${alteracao.codigo} já não existe no catálogo do GitHub.`);
      resumo.excluidos.push(`${copia.produtos[posicao].codigo} ${copia.produtos[posicao].nome}`);
      copia.produtos.splice(posicao, 1);
    } else if (alteracao.acao === "adicionar" || alteracao.acao === "editar") {
      const produto = aplicarProduto(copia, alteracao.produto, { novo: alteracao.acao === "adicionar" });
      (alteracao.acao === "adicionar" ? resumo.adicionados : resumo.editados).push(`${produto.codigo} ${produto.nome}`);
    } else {
      throw new Error(`Alteração desconhecida: ${alteracao.acao}`);
    }
  }
  if (copia.produtos.length === 0) throw new Error("O catálogo não pode ficar vazio.");
  dados.produtos = copia.produtos;
  return resumo;
}

// O que vai no data/versao.json para um catálogo.
function versaoDe(texto, dados, quando = new Date()) {
  return {
    sha256: sha256(Buffer.from(texto, "utf8")),
    total_produtos: dados.produtos.length,
    atualizado_em: quando.toISOString(),
  };
}

module.exports = {
  MODALIDADES, CHAVES_PRECO, CAMPOS_OPCIONAIS, sha256, paraCentavos, unidadeComercio, validar, corrigir, formatar,
  proximoCodigo, normalizarProduto, aplicarProduto, aplicarAlteracoes, versaoDe,
};
