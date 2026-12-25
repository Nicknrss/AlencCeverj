// Orçamentos e pedidos de televendas, salvos no próprio computador (orcamentos.json na pasta do programa).
//
// - O preço de cada item vem SEMPRE do catálogo, nunca da tela, e fica congelado:
//   se o preço mudar amanhã, o orçamento de hoje continua com o valor de hoje.
// - Todo orçamento grava QUEM ATENDEU (nome + código do funcionário).
// - Televendas (tipo "televenda"): grava também cliente, telefone, endereço, forma de pagamento,
//   troco, taxa de entrega e a situação da entrega (aberto → saiu → entregue / cancelado).

"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { MODALIDADES, paraCentavos } = require("./catalogo.js");
const { montarDoRobo } = require("./chatbot/src/relatorios.js");

const MAXIMO_POR_ITEM = 10000;
const PAGAMENTOS = { pix: "Pix", dinheiro: "Dinheiro", cartao: "Cartão" };
const SITUACOES = { aberto: "Em separação", saiu: "Saiu para entrega", entregue: "Entregue", cancelado: "Cancelado" };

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

function texto(valor, maximo) {
  return String(valor || "").trim().replace(/\s+/g, " ").slice(0, maximo);
}

function centavosDe(reais, oQue) {
  if (reais === null || reais === undefined || reais === "") return 0;
  const valor = Number(reais);
  if (!Number.isFinite(valor) || valor < 0) throw new Error(`${oQue} inválido.`);
  return Math.round(valor * 100);
}

// Desconto especial no total do orçamento. Precisa de autorização (código + senha) e respeita o limite
// de quem autorizou. tipo "percentual" (valor = 10 → 10%) ou "valor" (valor = 25.5 → R$ 25,50).
function calcularDesconto(pedido, subtotal, autorizacao) {
  if (!pedido) return null;
  if (!autorizacao) throw new Error("Desconto sem autorização. Digite o código e a senha de quem autoriza.");
  const valor = Number(pedido.valor);
  if (!Number.isFinite(valor) || valor <= 0) throw new Error("Desconto inválido.");
  let centavos;
  if (pedido.tipo === "percentual") centavos = Math.round((subtotal * valor) / 100);
  else if (pedido.tipo === "valor") centavos = Math.round(valor * 100);
  else throw new Error("Tipo de desconto inválido.");
  if (centavos <= 0) throw new Error("O desconto ficou em R$ 0,00.");
  if (centavos >= subtotal) throw new Error("O desconto não pode ser igual ou maior que o total.");
  const percentual = Math.round((centavos / subtotal) * 10000) / 100;
  if (percentual > autorizacao.descontoMaximo + 1e-9) {
    throw new Error(`${autorizacao.nome} pode dar no máximo ${autorizacao.descontoMaximo}% (este desconto é ${percentual}%).`);
  }
  return {
    tipo: pedido.tipo,
    valor,
    centavos,
    percentual,
    motivo: texto(pedido.motivo, 200),
    autorizado_por: autorizacao.codigo ? `${autorizacao.nome} (cód. ${autorizacao.codigo})` : autorizacao.nome,
    autorizado_codigo: autorizacao.codigo || null,
    autorizado_cargo: autorizacao.cargo || null,
  };
}

// Corrigindo um orçamento: o desconto já autorizado continua, sem passar da porcentagem que foi liberada.
function manterDesconto(anterior, subtotal) {
  const d = anterior && anterior.desconto;
  if (!d) throw new Error("Este orçamento não tinha desconto.");
  const maximo = Math.max(d.percentual, d.tipo === "percentual" ? d.valor : 0) + 0.01;      // folga do arredondamento
  const novo = calcularDesconto(d, subtotal, { nome: "O desconto autorizado", descontoMaximo: maximo });
  return { ...novo, autorizado_por: d.autorizado_por, autorizado_codigo: d.autorizado_codigo, autorizado_cargo: d.autorizado_cargo };
}

// Dados da entrega (televendas). Nome e endereço são obrigatórios.
function lerEntrega(entrada) {
  if (!entrada || typeof entrada !== "object") throw new Error("Faltam os dados da entrega.");
  const entrega = {
    cliente: texto(entrada.cliente, 100),
    telefone: texto(entrada.telefone, 30),
    endereco: texto(entrada.endereco, 150),
    numero: texto(entrada.numero, 20),
    bairro: texto(entrada.bairro, 60),
    complemento: texto(entrada.complemento, 100),
    referencia: texto(entrada.referencia, 150),
    pagamento: entrada.pagamento,
    taxa_centavos: centavosDe(entrada.taxa, "Taxa de entrega"),
    troco_para_centavos: entrada.pagamento === "dinheiro" ? centavosDe(entrada.trocoPara, "Troco") : 0,
  };
  if (!entrega.cliente) throw new Error("Digite o nome do cliente.");
  if (!entrega.endereco) throw new Error("Digite o endereço de entrega.");
  if (!PAGAMENTOS[entrega.pagamento]) throw new Error("Escolha a forma de pagamento.");
  return entrega;
}

// ---------- código próprio e correções ----------

// Código de 5 letras e números, começando por letra e sem os que se confundem (0/O, 1/I/L). O nº se repete em cada computador; o código, não.
const LETRAS = "ABCDEFGHJKMNPQRSTUVWXYZ";
function novoCodigo(usados) {
  for (;;) {
    const codigo = LETRAS[crypto.randomInt(LETRAS.length)] + Array.from({ length: 4 }, () => { const l = `${LETRAS}23456789`; return l[crypto.randomInt(l.length)]; }).join("");
    if (!usados.has(codigo)) return codigo;
  }
}

// quem marcou que saiu e que foi entregue
const entregaDe = (o) => (o.historico_situacao && o.historico_situacao.length ? { situacao: o.situacao, historico: o.historico_situacao } : null);

const versaoDe = (o) => o.versao || 1;
const resumoDosItens = (itens) => itens.map(({ codigo, nome, modalidade, descricao_modalidade, quantidade }) => ({ codigo, nome, modalidade, descricao_modalidade, quantidade }));

// O que tirar e o que pôr para ir de uma lista à outra.
function diferenca(antes, depois) {
  const chave = (i) => `${i.codigo} ${i.modalidade}`;
  const somar = (itens) => { const m = new Map(); for (const i of itens) m.set(chave(i), { ...i, quantidade: i.quantidade + (m.has(chave(i)) ? m.get(chave(i)).quantidade : 0) }); return m; };
  const [a, d] = [somar(resumoDosItens(antes)), somar(resumoDosItens(depois))];
  const sobra = (de, para) => [...de].map(([k, i]) => ({ ...i, quantidade: i.quantidade - (para.has(k) ? para.get(k).quantidade : 0) })).filter((i) => i.quantidade > 0);
  return { tirar: sobra(a, d), colocar: sobra(d, a) };
}

// O papel que o galpão tem na mão ficou velho? separacao guarda a versão e os itens de quando imprimiu.
function correcaoDo(orcamento, separacao) {
  if (!separacao || !separacao.itens) return null;
  const mudou = diferenca(separacao.itens, orcamento.itens);
  if (separacao.versao === versaoDe(orcamento) && !mudou.tirar.length && !mudou.colocar.length) return null;
  return { ...mudou, de: separacao.versao, para: versaoDe(orcamento) };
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

  gravar(todos) {
    fs.mkdirSync(path.dirname(this.arquivo), { recursive: true });
    fs.writeFileSync(`${this.arquivo}.tmp`, `${JSON.stringify(todos, null, 2)}\n`, "utf8");
    fs.renameSync(`${this.arquivo}.tmp`, this.arquivo);
  }

  buscar(id) {
    return this.listar().find((o) => o.id === id) || null;
  }

  // Maior número já usado (mesmo de orçamentos apagados), guardado à parte:
  // depois de apagar o histórico a numeração continua, e um PDF antigo nunca é sobrescrito.
  ultimoIdUsado(todos = this.listar()) {
    let guardado = 0;
    try { guardado = Number(fs.readFileSync(`${this.arquivo}.ultimo-id`, "utf8")) || 0; } catch { guardado = 0; }
    return Math.max(guardado, ...todos.map((o) => o.id), 0);
  }

  // Apaga orçamentos/pedidos do histórico (só o proprietário: quem chama confere).
  // ids: lista de números, ou "todos". Os PDFs já salvos na pasta Documentos não são apagados.
  apagar(ids) {
    const todos = this.listar();
    const apagar = ids === "todos" ? new Set(todos.map((o) => o.id)) : new Set((ids || []).map(Number));
    if (apagar.size === 0) throw new Error("Nenhum orçamento escolhido para apagar.");
    const ficam = todos.filter((o) => !apagar.has(o.id));
    const apagados = todos.length - ficam.length;
    fs.mkdirSync(path.dirname(this.arquivo), { recursive: true });
    fs.writeFileSync(`${this.arquivo}.ultimo-id`, String(this.ultimoIdUsado(todos)), "utf8");
    this.gravar(ficam);
    return { apagados, restam: ficam.length };
  }

  // autorizacao: quem liberou o desconto ({ nome, codigo, descontoMaximo }), vinda do seguranca.js.
  // atendente: quem está atendendo ({ nome, codigo, cargo }) — obrigatório.
  // Confere tudo e faz as contas. anterior: o orçamento que está sendo corrigido.
  montar(pedido, dadosCatalogo, autorizacao, anterior = null) {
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

    const subtotal = itens.reduce((soma, item) => soma + item.subtotal_centavos, 0);
    const desconto = pedido.desconto && pedido.desconto.manter ? manterDesconto(anterior, subtotal) : calcularDesconto(pedido.desconto, subtotal, autorizacao);
    const televenda = pedido.tipo === "televenda";
    const entrega = televenda ? lerEntrega(pedido.entrega) : null;
    const total = subtotal - (desconto ? desconto.centavos : 0) + (entrega ? entrega.taxa_centavos : 0);
    if (entrega && entrega.pagamento === "dinheiro" && entrega.troco_para_centavos && entrega.troco_para_centavos < total) {
      throw new Error("O valor para troco é menor que o total do pedido.");
    }

    return {
      tipo: televenda ? "televenda" : "balcao", cliente: televenda ? entrega.cliente : texto(pedido.cliente, 100), observacao: String(pedido.observacao || "").trim().slice(0, 500),
      itens, subtotal_centavos: subtotal, desconto, entrega, total_centavos: total,
      galpao: pedido.galpao === undefined ? televenda : Boolean(pedido.galpao),      // aparece na aba Galpão para separar
    };
  }

  criar(pedido, dadosCatalogo, autorizacao = null, atendente = null) {
    if (!atendente || !atendente.codigo) throw new Error("Digite o seu código antes de gerar o orçamento.");
    const montado = this.montar(pedido, dadosCatalogo, autorizacao);
    const todos = this.listar();
    const doRobo = /^whatsapp-(\d+)-[\d-]+$/.exec(pedido.roboUid || "");
    const orcamento = {
      id: this.ultimoIdUsado(todos) + 1,
      uid: doRobo ? pedido.roboUid : crypto.randomUUID(),   // identifica entre os computadores da loja
      codigo: doRobo ? `W${doRobo[1]}` : novoCodigo(new Set(todos.map((o) => o.codigo))),      // o que as pessoas falam e pesquisam
      versao: 1,
      criado_em: new Date().toISOString(),
      atendente: { nome: atendente.nome, codigo: atendente.codigo, cargo: atendente.cargo || null },
      direta: Boolean(pedido.direta),      // recebido na hora, sem ir para a fila de ninguém
      ...montado,
      situacao: montado.tipo === "televenda" ? "aberto" : null,
      caixa: { situacao: "esperando", recebimento: null, separacao: null, enviado: false },
    };
    todos.push(orcamento);
    this.gravar(todos);
    return orcamento;
  }

  // A versão nova de um orçamento (não grava). Código, número, dono e data continuam; a versão anterior fica guardada.
  corrigir(anterior, pedido, dadosCatalogo, autorizacao, quem) {
    const { caixa, ...antes } = anterior;
    const montado = this.montar({ ...pedido, tipo: antes.tipo }, dadosCatalogo, autorizacao, antes);
    return {
      ...antes, ...montado, versao: versaoDe(antes) + 1, corrigido: { em: new Date().toISOString(), quem },
      versoes: [...(antes.versoes || []), { versao: versaoDe(antes), quem: antes.corrigido ? antes.corrigido.quem : antes.atendente, em: antes.corrigido ? antes.corrigido.em : antes.criado_em, itens: resumoDosItens(antes.itens), total_centavos: antes.total_centavos }],
    };
  }

  // Troca pelos dados da versão nova, se este computador tem o orçamento.
  trocarVersao(uid, { computador, ...dados }) {
    const todos = this.listar();
    const i = todos.findIndex((o) => o.uid === uid && o.caixa);
    if (i < 0) return;
    todos[i] = { ...dados, id: todos[i].id, situacao: todos[i].situacao, caixa: todos[i].caixa };
    this.gravar(todos);
  }

  // Muda o que se sabe do caixa. se: só muda se ainda estiver nesta situação. Devolve true se achou e pôde mudar.
  anotarCaixa(uid, mudancas, se = null) {
    const todos = this.listar();
    const orcamento = todos.find((o) => o.uid === uid && o.caixa);
    if (!orcamento || (se && orcamento.caixa.situacao !== se)) return false;
    const novo = { ...orcamento.caixa, ...mudancas };
    if (JSON.stringify(novo) !== JSON.stringify(orcamento.caixa)) { orcamento.caixa = novo; this.gravar(todos); }
    return true;
  }

  // Televendas: muda a situação da entrega (e guarda quando mudou)
  mudarSituacao(id, situacao, quem = null) {
    if (!SITUACOES[situacao]) throw new Error("Situação inválida.");
    const todos = this.listar();
    const orcamento = todos.find((o) => o.id === id);
    if (!orcamento || orcamento.tipo !== "televenda") throw new Error(`Pedido nº ${id} não encontrado.`);
    orcamento.situacao = situacao;
    orcamento.historico_situacao = [...(orcamento.historico_situacao || []), { situacao, em: new Date().toISOString(), quem }];
    if (orcamento.caixa) orcamento.caixa.entregaEnviada = false;      // a loja precisa saber quem marcou
    this.gravar(todos);
    return orcamento;
  }
}

// ---------- textos usados no PDF e no cupom ----------

function reais(centavos) {
  return (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function dataBrasil(iso) {
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function quemAtendeu(orcamento) {
  if (!orcamento.atendente) return "";
  return orcamento.atendente.codigo === "CAIXA" ? "Caixa (venda direta)" : `${orcamento.atendente.nome} (cód. ${orcamento.atendente.codigo})`;
}

function enderecoCompleto(entrega) {
  const rua = [entrega.endereco, entrega.numero].filter(Boolean).join(", ");
  return [rua, entrega.bairro].filter(Boolean).join(" — ");
}

function textoPagamento(orcamento) {
  const e = orcamento.entrega;
  if (!e) return "";
  let resultado = PAGAMENTOS[e.pagamento] || "Perguntar ao cliente";
  if (e.pagamento === "dinheiro" && e.troco_para_centavos > orcamento.total_centavos) {
    resultado += ` — troco para ${reais(e.troco_para_centavos)} (levar ${reais(e.troco_para_centavos - orcamento.total_centavos)})`;
  } else if (e.pagamento === "dinheiro") {
    resultado += " — sem troco";
  }
  return resultado;
}

// ---------- página do PDF (A4) ----------

function escapar(valor) {
  return String(valor).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function rodapeDaTabela(orcamento) {
  const linhas = [];
  const d = orcamento.desconto;
  const taxa = orcamento.entrega ? orcamento.entrega.taxa_centavos : 0;
  if (d || taxa) linhas.push(`<tr class="menor"><td colspan="5" class="n">Subtotal</td><td class="n">${reais(orcamento.subtotal_centavos)}</td></tr>`);
  if (d) {
    const como = d.tipo === "percentual" ? `${String(d.valor).replace(".", ",")}%` : reais(d.centavos);
    linhas.push(`<tr class="desconto"><td colspan="5" class="n">Desconto (${como}${d.motivo ? ` · ${escapar(d.motivo)}` : ""} · autorizado por ${escapar(d.autorizado_por)})</td><td class="n">− ${reais(d.centavos)}</td></tr>`);
  }
  if (taxa) linhas.push(`<tr class="menor"><td colspan="5" class="n">Taxa de entrega</td><td class="n">${reais(taxa)}</td></tr>`);
  linhas.push(`<tr><td colspan="5" class="n">Total</td><td class="n">${reais(orcamento.total_centavos)}</td></tr>`);
  return linhas.join("");
}

// qrPix: imagem (data URL) do QR Code do Pix, ou null
function paginaDoOrcamento(orcamento, nomeLoja, qrPix = null) {
  const linhas = orcamento.itens.map((item) => `
      <tr>
        <td>${escapar(item.codigo)}</td>
        <td>${escapar(item.nome)}</td>
        <td>${escapar(item.descricao_modalidade)}</td>
        <td class="n">${item.quantidade}</td>
        <td class="n">${reais(item.preco_centavos)}</td>
        <td class="n">${reais(item.subtotal_centavos)}</td>
      </tr>`).join("");
  const e = orcamento.entrega;
  const titulo = orcamento.tipo === "televenda" ? `Pedido nº ${orcamento.id} — Televendas` : `Orçamento nº ${orcamento.id}${orcamento.codigo ? ` · ${orcamento.codigo}` : ""}`;
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>${escapar(titulo)}</title>
<style>
  @page { size: A4; margin: 15mm; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #111; font-size: 11pt; }
  h1 { font-size: 20pt; margin: 0 0 4mm; text-align: center; }
  h2 { font-size: 14pt; margin: 0 0 2mm; }
  p { margin: 0 0 1mm; }
  .cabecalho { display: flex; justify-content: space-between; gap: 8mm; }
  .entrega { margin-top: 4mm; padding: 3mm 4mm; border: 1px solid #d0d5dd; border-radius: 2mm; }
  table { width: 100%; border-collapse: collapse; margin-top: 6mm; }
  th { background: #3d3a97; color: #fff; text-align: left; padding: 2mm; }
  td { padding: 2mm; border-bottom: 1px solid #e5e7eb; }
  tbody tr:nth-child(even) td { background: #f3f3f8; }
  .n { text-align: right; white-space: nowrap; }
  tfoot td { font-weight: 700; border-bottom: 0; }
  tfoot tr:first-child td { border-top: 1.5px solid #111; }
  tfoot .desconto td { font-weight: 400; color: #3d3a97; }
  tfoot .menor td { font-weight: 400; }
  .obs { margin-top: 6mm; }
  .pix { margin-top: 8mm; display: flex; align-items: center; gap: 5mm; }
  .pix img { width: 34mm; height: 34mm; }
  .rodape { margin-top: 10mm; font-size: 8pt; color: #6b7280; }
</style></head><body>
  ${nomeLoja ? `<h1>${escapar(nomeLoja)}</h1>` : ""}
  <div class="cabecalho">
    <div>
      <h2>${escapar(titulo)}</h2>
      <p>Data: ${dataBrasil(orcamento.criado_em)}</p>
      ${orcamento.cliente ? `<p>Cliente: ${escapar(orcamento.cliente)}</p>` : ""}
    </div>
    <div>${orcamento.atendente ? `<p>Atendido por: <strong>${escapar(quemAtendeu(orcamento))}</strong></p>` : ""}</div>
  </div>
  ${e ? `<div class="entrega">
    <p><strong>Entrega:</strong> ${escapar(enderecoCompleto(e))}</p>
    ${e.complemento ? `<p>Complemento: ${escapar(e.complemento)}</p>` : ""}
    ${e.referencia ? `<p>Referência: ${escapar(e.referencia)}</p>` : ""}
    ${e.telefone ? `<p>Telefone: ${escapar(e.telefone)}</p>` : ""}
    <p>Pagamento: ${escapar(textoPagamento(orcamento))}</p>
  </div>` : ""}
  <table>
    <thead><tr><th>Cód.</th><th>Produto</th><th>Modalidade</th><th class="n">Qtd</th><th class="n">Preço</th><th class="n">Subtotal</th></tr></thead>
    <tbody>${linhas}</tbody>
    <tfoot>${rodapeDaTabela(orcamento)}</tfoot>
  </table>
  ${orcamento.observacao ? `<p class="obs">Observação: ${escapar(orcamento.observacao)}</p>` : ""}
  ${qrPix ? `<div class="pix"><img src="${qrPix}" alt=""><p>Pague com Pix: aponte a câmera do app do banco.<br>Valor já incluso: <strong>${reais(orcamento.total_centavos)}</strong></p></div>` : ""}
  <p class="rodape">Documento sem valor fiscal. Preços sujeitos a alteração.</p>
</body></html>`;
}

module.exports = {
  Orcamentos, versaoDe, resumoDosItens, diferenca, correcaoDo, entregaDe, paginaDoOrcamento, PAGAMENTOS, SITUACOES,
  reais, dataBrasil, quemAtendeu, enderecoCompleto, textoPagamento, montarDoRobo };
