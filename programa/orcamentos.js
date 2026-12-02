// Orçamentos salvos no próprio computador (arquivo orcamentos.json na pasta do programa).
// O preço de cada item vem SEMPRE do catálogo, nunca da tela, e fica congelado no orçamento:
// se o preço mudar amanhã, o orçamento de hoje continua com o valor de hoje.

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { MODALIDADES, paraCentavos } = require("./catalogo.js");

const MAXIMO_POR_ITEM = 10000;

function nomeModalidade(produto, modalidade) {
  const tipo = produto.embalagem ? produto.embalagem.tipo : "Unidade";
  return {
    UNIDADE_NORMAL: "Unidade",
    EMBALAGEM_NORMAL: tipo,
    EMBALAGEM_COMERCIO: `${tipo} comércio`,
    UNIDADE_COMERCIO: "Unidade comércio",
  }[modalidade];
}

function descricaoModalidade(produto, modalidade) {
  const nome = nomeModalidade(produto, modalidade);
  if (produto.embalagem && (modalidade === "EMBALAGEM_NORMAL" || modalidade === "EMBALAGEM_COMERCIO")) {
    return `${nome} c/ ${produto.embalagem.quantidade}`;
  }
  return nome;
}

class Orcamentos {
  constructor(arquivo) {
    this.arquivo = arquivo;
  }

  listar() {
    try {
      return JSON.parse(fs.readFileSync(this.arquivo, "utf8"));
    } catch {
      return [];
    }
  }

  buscar(id) {
    return this.listar().find((o) => o.id === id) || null;
  }

  criar(pedido, dadosCatalogo) {
    const produtos = new Map(dadosCatalogo.produtos.map((p) => [p.codigo, p]));
    const chaves = Object.fromEntries(MODALIDADES);
    if (!Array.isArray(pedido.itens) || pedido.itens.length === 0) throw new Error("O orçamento está vazio.");

    const itens = pedido.itens.map((item) => {
      const produto = produtos.get(item.codigo);
      if (!produto || !produto.ativo) throw new Error(`O produto ${item.codigo} não está mais no catálogo.`);
      const chave = chaves[item.modalidade];
      const preco = chave ? paraCentavos(produto.precos[chave]) : null;
      if (preco === null) throw new Error(`${produto.nome} não é mais vendido como "${item.modalidade}".`);
      const quantidade = Number(item.quantidade);
      if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > MAXIMO_POR_ITEM) {
        throw new Error(`Quantidade inválida em ${produto.nome}.`);
      }
      return {
        codigo: produto.codigo,
        nome: produto.nome,
        modalidade: item.modalidade,
        descricao_modalidade: descricaoModalidade(produto, item.modalidade),
        quantidade,
        preco_centavos: preco,
        subtotal_centavos: preco * quantidade,
      };
    });

    const todos = this.listar();
    const orcamento = {
      id: todos.reduce((maior, o) => Math.max(maior, o.id), 0) + 1,
      criado_em: new Date().toISOString(),
      cliente: String(pedido.cliente || "").trim().slice(0, 100),
      observacao: String(pedido.observacao || "").trim().slice(0, 500),
      itens,
      total_centavos: itens.reduce((soma, item) => soma + item.subtotal_centavos, 0),
    };
    todos.push(orcamento);
    fs.mkdirSync(path.dirname(this.arquivo), { recursive: true });
    fs.writeFileSync(`${this.arquivo}.tmp`, `${JSON.stringify(todos, null, 2)}\n`, "utf8");
    fs.renameSync(`${this.arquivo}.tmp`, this.arquivo);
    return orcamento;
  }
}

// ---------- página do PDF / impressão ----------

function escapar(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function reais(centavos) {
  return (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function dataBrasil(iso) {
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function paginaDoOrcamento(orcamento, nomeLoja) {
  const linhas = orcamento.itens.map((item) => `
      <tr>
        <td>${escapar(item.codigo)}</td>
        <td>${escapar(item.nome)}</td>
        <td>${escapar(item.descricao_modalidade)}</td>
        <td class="n">${item.quantidade}</td>
        <td class="n">${reais(item.preco_centavos)}</td>
        <td class="n">${reais(item.subtotal_centavos)}</td>
      </tr>`).join("");
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Orçamento ${orcamento.id}</title>
<style>
  @page { size: A4; margin: 15mm; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #111; font-size: 11pt; }
  h1 { font-size: 20pt; margin: 0 0 4mm; text-align: center; }
  h2 { font-size: 14pt; margin: 0 0 2mm; }
  p { margin: 0 0 1mm; }
  table { width: 100%; border-collapse: collapse; margin-top: 6mm; }
  th { background: #0f766e; color: #fff; text-align: left; padding: 2mm; }
  td { padding: 2mm; border-bottom: 1px solid #e5e7eb; }
  tbody tr:nth-child(even) td { background: #f1f5f4; }
  .n { text-align: right; white-space: nowrap; }
  tfoot td { font-weight: 700; border-top: 1.5px solid #111; border-bottom: 0; }
  .obs { margin-top: 6mm; }
  .rodape { margin-top: 10mm; font-size: 8pt; color: #6b7280; }
</style></head><body>
  ${nomeLoja ? `<h1>${escapar(nomeLoja)}</h1>` : ""}
  <h2>Orçamento nº ${orcamento.id}</h2>
  <p>Data: ${dataBrasil(orcamento.criado_em)}</p>
  ${orcamento.cliente ? `<p>Cliente: ${escapar(orcamento.cliente)}</p>` : ""}
  <table>
    <thead><tr><th>Cód.</th><th>Produto</th><th>Modalidade</th><th class="n">Qtd</th><th class="n">Preço</th><th class="n">Subtotal</th></tr></thead>
    <tbody>${linhas}</tbody>
    <tfoot><tr><td colspan="5" class="n">Total</td><td class="n">${reais(orcamento.total_centavos)}</td></tr></tfoot>
  </table>
  ${orcamento.observacao ? `<p class="obs">Observação: ${escapar(orcamento.observacao)}</p>` : ""}
  <p class="rodape">Documento sem valor fiscal. Preços sujeitos a alteração.</p>
</body></html>`;
}

module.exports = { Orcamentos, paginaDoOrcamento };
