// Cupons para a impressora térmica (Elgin i9, bobina 80 mm). NÃO é documento fiscal.
//
//   - NOTA DO CLIENTE: itens, total, quem atendeu e o QR Code do Pix com o valor.
//   - COMANDA DE ENTREGA (televendas): cliente, telefone, endereço, itens, total, pagamento/troco.
//
// O cupom é montado primeiro como uma lista de linhas { estilo, texto } (fácil de testar);
// depois vira bytes ESC/POS (a "língua" da impressora) ou HTML (para o PDF de 80 mm).

"use strict";

const { reais, dataBrasil, quemAtendeu, enderecoCompleto, textoPagamento } = require("./orcamentos.js");

const COLUNAS = 48;   // letras por linha na bobina de 80 mm (fonte normal)

// ---------- montar as linhas ----------

function dividir(texto, largura) {
  const linhas = [];
  let atual = "";
  for (let palavra of String(texto).split(/\s+/).filter(Boolean)) {
    while (palavra.length > largura) {
      if (atual) { linhas.push(atual); atual = ""; }
      linhas.push(palavra.slice(0, largura));
      palavra = palavra.slice(largura);
    }
    if (!atual) atual = palavra;
    else if (atual.length + 1 + palavra.length <= largura) atual += ` ${palavra}`;
    else { linhas.push(atual); atual = palavra; }
  }
  if (atual) linhas.push(atual);
  return linhas.length ? linhas : [""];
}

function esquerdaDireita(esquerda, direita, largura = COLUNAS) {
  return esquerda + " ".repeat(Math.max(1, largura - esquerda.length - direita.length)) + direita;
}

function cabecalho(linhas, orcamento, nomeLoja, titulo) {
  const traco = "-".repeat(COLUNAS);
  if (nomeLoja) linhas.push({ estilo: "titulo", texto: nomeLoja });
  linhas.push({ estilo: "centro", texto: titulo });
  linhas.push({ estilo: "normal", texto: traco });
  const nome = orcamento.tipo === "televenda" ? `Pedido nº ${orcamento.id}` : `Orçamento nº ${orcamento.id}`;
  linhas.push({ estilo: "negrito", texto: esquerdaDireita(nome, dataBrasil(orcamento.criado_em).replace(",", "")) });
  if (orcamento.atendente) linhas.push({ estilo: "normal", texto: `Atendido por: ${quemAtendeu(orcamento)}`.slice(0, COLUNAS) });
}

function blocoDeItens(linhas, orcamento, { comPreco }) {
  const traco = "-".repeat(COLUNAS);
  const pontilhado = "- ".repeat(COLUNAS / 2).trimEnd();
  const recuo = "    ";
  const n = orcamento.itens.length;
  linhas.push({ estilo: "normal", texto: traco });
  linhas.push({ estilo: "normal", texto: `${n} ${n === 1 ? "item" : "itens"}` });
  orcamento.itens.forEach((item, i) => {
    if (i > 0) linhas.push({ estilo: "normal", texto: pontilhado });
    const nome = dividir(`${item.codigo} ${item.nome}`, COLUNAS - recuo.length);
    linhas.push({ estilo: "negrito", texto: `${String(i + 1).padStart(2, "0")}  ${nome[0]}` });
    for (const parte of nome.slice(1)) linhas.push({ estilo: "negrito", texto: recuo + parte });
    if (comPreco) {
      const conta = `${recuo}${item.quantidade} x ${item.descricao_modalidade} ${reais(item.preco_centavos)}`;
      const subtotal = reais(item.subtotal_centavos);
      if (conta.length + 1 + subtotal.length > COLUNAS) {
        linhas.push({ estilo: "normal", texto: conta.slice(0, COLUNAS) });
        linhas.push({ estilo: "normal", texto: subtotal.padStart(COLUNAS) });
      } else {
        linhas.push({ estilo: "normal", texto: esquerdaDireita(conta, subtotal) });
      }
    } else {
      linhas.push({ estilo: "grande", texto: `${recuo}${item.quantidade} x ${item.descricao_modalidade}` });
    }
  });
  linhas.push({ estilo: "normal", texto: traco });
}

function blocoDeTotais(linhas, orcamento) {
  const d = orcamento.desconto;
  const taxa = orcamento.entrega ? orcamento.entrega.taxa_centavos : 0;
  if (d || taxa) linhas.push({ estilo: "normal", texto: esquerdaDireita("Subtotal", reais(orcamento.subtotal_centavos)) });
  if (d) {
    linhas.push({ estilo: "normal", texto: esquerdaDireita("Desconto", `- ${reais(d.centavos)}`) });
    for (const parte of dividir(`Autorizado por ${d.autorizado_por}${d.motivo ? ` (${d.motivo})` : ""}`, COLUNAS)) {
      linhas.push({ estilo: "normal", texto: parte });
    }
  }
  if (taxa) linhas.push({ estilo: "normal", texto: esquerdaDireita("Taxa de entrega", reais(taxa)) });
  linhas.push({ estilo: "titulo", texto: `TOTAL ${reais(orcamento.total_centavos)}` });
}

function blocoDeObservacao(linhas, orcamento) {
  if (!orcamento.observacao) return;
  linhas.push({ estilo: "normal", texto: "" });
  for (const parte of dividir(`Obs.: ${orcamento.observacao}`, COLUNAS)) linhas.push({ estilo: "normal", texto: parte });
}

// NOTA DO CLIENTE (balcão e televendas). pix: texto do Pix copia e cola, ou null.
function linhasDaNota(orcamento, { nomeLoja, pix }) {
  const linhas = [];
  cabecalho(linhas, orcamento, nomeLoja, orcamento.tipo === "televenda" ? "PEDIDO - NÃO É DOCUMENTO FISCAL" : "ORÇAMENTO - NÃO É DOCUMENTO FISCAL");
  if (orcamento.cliente) for (const parte of dividir(`Cliente: ${orcamento.cliente}`, COLUNAS)) linhas.push({ estilo: "normal", texto: parte });
  blocoDeItens(linhas, orcamento, { comPreco: true });
  blocoDeTotais(linhas, orcamento);
  if (orcamento.entrega) for (const parte of dividir(`Pagamento: ${textoPagamento(orcamento)}`, COLUNAS)) linhas.push({ estilo: "normal", texto: parte });
  blocoDeObservacao(linhas, orcamento);
  const mostrarPix = pix && (!orcamento.entrega || orcamento.entrega.pagamento === "pix");
  if (mostrarPix) {
    linhas.push({ estilo: "normal", texto: "-".repeat(COLUNAS) });
    linhas.push({ estilo: "centro", texto: "Pague com Pix (valor já incluso)" });
    linhas.push({ estilo: "qrcode", texto: pix });
    linhas.push({ estilo: "centro", texto: `${reais(orcamento.total_centavos)} · ORC${orcamento.id}` });
  }
  linhas.push({ estilo: "normal", texto: "" });
  linhas.push({ estilo: "centro", texto: "Preços sujeitos a alteração." });
  return linhas;
}

// COMANDA DE ENTREGA (só televendas): o entregador leva esta.
function linhasDaComanda(orcamento, { nomeLoja }) {
  const e = orcamento.entrega;
  const linhas = [];
  cabecalho(linhas, orcamento, nomeLoja, "COMANDA DE ENTREGA");
  linhas.push({ estilo: "normal", texto: "-".repeat(COLUNAS) });
  for (const parte of dividir(e.cliente, COLUNAS / 2)) linhas.push({ estilo: "grande", texto: parte });
  if (e.telefone) linhas.push({ estilo: "negrito", texto: `Tel.: ${e.telefone}` });
  for (const parte of dividir(enderecoCompleto(e), COLUNAS)) linhas.push({ estilo: "negrito", texto: parte });
  if (e.complemento) for (const parte of dividir(`Compl.: ${e.complemento}`, COLUNAS)) linhas.push({ estilo: "normal", texto: parte });
  if (e.referencia) for (const parte of dividir(`Ref.: ${e.referencia}`, COLUNAS)) linhas.push({ estilo: "normal", texto: parte });
  blocoDeItens(linhas, orcamento, { comPreco: false });
  linhas.push({ estilo: "titulo", texto: `TOTAL ${reais(orcamento.total_centavos)}` });
  for (const parte of dividir(`Pagamento: ${textoPagamento(orcamento)}`, COLUNAS)) linhas.push({ estilo: "negrito", texto: parte });
  blocoDeObservacao(linhas, orcamento);
  linhas.push({ estilo: "normal", texto: "" });
  linhas.push({ estilo: "normal", texto: "Entregador: " + "_".repeat(COLUNAS - 12) });
  linhas.push({ estilo: "normal", texto: "" });
  linhas.push({ estilo: "normal", texto: "Recebido por: " + "_".repeat(COLUNAS - 14) });
  return linhas;
}

// Os cupons de um orçamento: balcão = só a nota; televendas = comanda + nota do cliente.
function cuponsDo(orcamento, opcoes) {
  if (orcamento.tipo === "televenda") {
    return [
      { nome: "comanda", titulo: "Comanda de entrega", linhas: linhasDaComanda(orcamento, opcoes) },
      { nome: "nota", titulo: "Nota do cliente", linhas: linhasDaNota(orcamento, opcoes) },
    ];
  }
  return [{ nome: "nota", titulo: "Nota", linhas: linhasDaNota(orcamento, opcoes) }];
}

// ---------- ESC/POS (bytes para a impressora) ----------

// Tabela de caracteres "Português" da impressora (cp860), só com o que o português usa.
const CP860 = {
  "Ç": 0x80, "ü": 0x81, "é": 0x82, "â": 0x83, "ã": 0x84, "à": 0x85, "Á": 0x86, "ç": 0x87, "ê": 0x88, "Ê": 0x89,
  "è": 0x8a, "Í": 0x8b, "Ô": 0x8c, "ì": 0x8d, "Ã": 0x8e, "Â": 0x8f, "É": 0x90, "À": 0x91, "È": 0x92, "ô": 0x93,
  "õ": 0x94, "ò": 0x95, "Ú": 0x96, "ù": 0x97, "Ì": 0x98, "Õ": 0x99, "Ü": 0x9a, "Ù": 0x9d, "Ó": 0x9f, "á": 0xa0,
  "í": 0xa1, "ó": 0xa2, "ú": 0xa3, "ñ": 0xa4, "Ñ": 0xa5, "ª": 0xa6, "º": 0xa7, "°": 0xf8, "·": 0xfa,
};
const TROCAS = { "−": "-", "–": "-", "—": "-", "×": "x", " ": " ", " ": " ", "“": "\"", "”": "\"", "‘": "'", "’": "'" };

function cp860(texto) {
  const bytes = [];
  for (const letra of String(texto)) {
    const c = TROCAS[letra] || letra;
    const codigo = c.charCodeAt(0);
    if (codigo >= 0x20 && codigo < 0x7f) bytes.push(codigo);
    else if (CP860[c] !== undefined) bytes.push(CP860[c]);
    else bytes.push(0x3f);   // "?"
  }
  return Buffer.from(bytes);
}

const ESC = {
  iniciar: Buffer.from([0x1b, 0x40]),                  // ESC @  : volta tudo ao padrão
  tabela: Buffer.from([0x1b, 0x74, 3]),                // ESC t 3: tabela PC860 (português)
  negritoLiga: Buffer.from([0x1b, 0x45, 1]), negritoDesliga: Buffer.from([0x1b, 0x45, 0]),
  esquerda: Buffer.from([0x1b, 0x61, 0]), centro: Buffer.from([0x1b, 0x61, 1]),
  grande: Buffer.from([0x1d, 0x21, 0x11]), alto: Buffer.from([0x1d, 0x21, 0x01]), normal: Buffer.from([0x1d, 0x21, 0x00]),
  avancarECortar: Buffer.from([0x1b, 0x64, 4, 0x1d, 0x56, 1]),   // avança 4 linhas e faz corte parcial
};

// QR Code desenhado pela própria impressora (GS ( k): modelo 2, quadradinho 6, correção M.
function qrcode(texto) {
  const dados = Buffer.from(texto, "ascii");
  const tamanho = dados.length + 3;
  return Buffer.concat([
    Buffer.from([0x1d, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0]),
    Buffer.from([0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x43, 6]),
    Buffer.from([0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31]),
    Buffer.from([0x1d, 0x28, 0x6b, tamanho % 256, Math.floor(tamanho / 256), 0x31, 0x50, 0x30]), dados,
    Buffer.from([0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30]),
  ]);
}

// Vários cupons → um só envio para a impressora, com corte depois de cada um.
function escpos(cupons) {
  const partes = [ESC.iniciar, ESC.tabela];
  const quebra = Buffer.from("\n");
  for (const cupom of cupons) {
    for (const { estilo, texto } of cupom.linhas) {
      if (estilo === "qrcode") { partes.push(ESC.centro, qrcode(texto), quebra, ESC.esquerda); continue; }
      const corpo = Buffer.concat([cp860(texto), quebra]);
      if (estilo === "titulo") partes.push(ESC.centro, ESC.negritoLiga, ESC.grande, corpo, ESC.normal, ESC.negritoDesliga, ESC.esquerda);
      else if (estilo === "grande") partes.push(ESC.negritoLiga, ESC.alto, corpo, ESC.normal, ESC.negritoDesliga);
      else if (estilo === "centro") partes.push(ESC.centro, corpo, ESC.esquerda);
      else if (estilo === "negrito") partes.push(ESC.negritoLiga, corpo, ESC.negritoDesliga);
      else partes.push(corpo);
    }
    partes.push(ESC.avancarECortar);
  }
  return Buffer.concat(partes);
}

// ---------- HTML (PDF de 80 mm / prévia na tela) ----------

function escapar(valor) {
  return String(valor).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// qrImagem: data URL do QR (gerado pelo main.js com a biblioteca qrcode)
function html(cupons, qrImagem = null) {
  const blocos = cupons.map((cupom) => `<section>${cupom.linhas.map(({ estilo, texto }) => {
    if (estilo === "qrcode") return qrImagem ? `<div class="qr"><img src="${qrImagem}" alt=""></div>` : "";
    return `<div class="${estilo}">${escapar(texto) || "&nbsp;"}</div>`;
  }).join("")}</section>`).join("");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>
  @page { size: 80mm auto; margin: 4mm; }
  body { margin: 0; font: 9pt/1.35 "Cascadia Mono", Consolas, monospace; color: #000; }
  section { white-space: pre; page-break-after: always; }
  section:last-child { page-break-after: auto; }
  .titulo { text-align: center; font-weight: 700; font-size: 13pt; white-space: normal; }
  .grande { font-weight: 700; font-size: 11pt; }
  .centro { text-align: center; white-space: normal; }
  .negrito { font-weight: 700; }
  .qr { text-align: center; } .qr img { width: 38mm; height: 38mm; }
</style></head><body>${blocos}</body></html>`;
}

module.exports = { COLUNAS, linhasDaNota, linhasDaComanda, cuponsDo, escpos, html, cp860 };
