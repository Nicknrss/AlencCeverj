// Notas e relatórios em PDF, só com texto: cada nota ocupa 2 ou 3 KB. São feitas na hora, a partir do que já está guardado,
// então não ocupam espaço no servidor. É controle da loja, NÃO é nota fiscal (NF-e/NFC-e).
"use strict";

const zlib = require("node:zlib");
const { PAGAMENTOS, responsaveis } = require("./relatorios.js");

// Largura de cada letra (de 32 a 126), das fontes Helvetica e Helvetica-Bold que todo leitor de PDF já tem.
const N = "278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584".split(" ").map(Number);
const B = "278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584".split(" ").map(Number);
const ESPECIAIS = { "–": 0x96, "—": 0x97, "•": 0x95, "’": 0x92, "‘": 0x91, "“": 0x93, "”": 0x94, "…": 0x85 };

const normal = (t) => String(t ?? "").replace(/[\s\u00a0\u202f]+/g, " ");
const reais = (c) => normal((c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const quando = (iso) => normal(new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })).replace(",", "");
const hora = (iso) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

function largura(texto, tamanho, negrito) {
  const tabela = negrito ? B : N;
  let soma = 0;
  for (const l of texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "")) soma += tabela[l.charCodeAt(0) - 32] || 556;
  return (soma * tamanho) / 1000;
}

// letras fora da tabela do Windows (emoji, por exemplo) viram "?"; parênteses e barra são especiais no PDF
function escrever(texto) {
  let saida = "";
  for (const letra of texto) {
    const c = ESPECIAIS[letra] || letra.codePointAt(0);
    if (c > 255 || (c > 126 && c < 160 && !ESPECIAIS[letra])) saida += "?";
    else if (c > 126) saida += `\\${c.toString(8).padStart(3, "0")}`;
    else saida += "()\\".includes(letra) ? `\\${letra}` : letra;
  }
  return saida;
}

class Pdf {
  constructor({ largura: l = 420, altura: a = 595, margem = 32, titulo = "" } = {}) {
    Object.assign(this, { l, a, margem, titulo, paginas: [] });
    this.nova();
  }

  nova() { this.paginas.push([]); this.y = this.a - this.margem; }
  espaco(precisa) { if (this.y - precisa < this.margem) this.nova(); }
  pular(quanto = 6) { this.y -= quanto; }

  quebrar(texto, maximo, tamanho, negrito) {
    const linhas = [];
    let atual = "";
    for (let palavra of normal(texto).trim().split(" ")) {
      while (largura(palavra, tamanho, negrito) > maximo) {       // palavra sem espaço maior que a linha
        let n = palavra.length;
        while (n > 1 && largura(palavra.slice(0, n), tamanho, negrito) > maximo) n -= 1;
        if (atual) { linhas.push(atual); atual = ""; }
        linhas.push(palavra.slice(0, n));
        palavra = palavra.slice(n);
      }
      const junto = atual ? `${atual} ${palavra}` : palavra;
      if (largura(junto, tamanho, negrito) <= maximo) atual = junto;
      else { linhas.push(atual); atual = palavra; }
    }
    if (atual) linhas.push(atual);
    return linhas;
  }

  por(x, texto, tamanho, negrito, cinza) {
    this.paginas.at(-1).push(`BT /${negrito ? "F2" : "F1"} ${tamanho} Tf ${cinza ? "0.4 g" : "0 g"} ${x.toFixed(1)} ${this.y.toFixed(1)} Td (${escrever(texto)}) Tj ET`);
  }

  texto(texto, { tamanho = 9.5, negrito = false, cinza = false, recuo = 0, centro = false } = {}) {
    const cabe = this.l - 2 * this.margem - recuo;
    for (const linha of this.quebrar(texto, cabe, tamanho, negrito)) {
      this.espaco(tamanho * 1.4);
      this.y -= tamanho * 1.4;
      this.por(centro ? (this.l - largura(linha, tamanho, negrito)) / 2 : this.margem + recuo, linha, tamanho, negrito, cinza);
    }
  }

  // nome à esquerda, valor à direita
  par(nome, valor, { tamanho = 9.5, negrito = false, cinza = false, recuo = 0 } = {}) {
    const v = normal(valor);
    const lv = largura(v, tamanho, negrito);
    const linhas = this.quebrar(nome, this.l - 2 * this.margem - recuo - lv - 10, tamanho, negrito);
    linhas.forEach((linha, i) => {
      this.espaco(tamanho * 1.4);
      this.y -= tamanho * 1.4;
      this.por(this.margem + recuo, linha, tamanho, negrito, cinza);
      if (i === 0) this.por(this.l - this.margem - lv, v, tamanho, negrito, cinza);
    });
  }

  risco() {
    this.espaco(12);
    this.y -= 7;
    this.paginas.at(-1).push(`0.8 G 0.6 w ${this.margem} ${this.y.toFixed(1)} m ${this.l - this.margem} ${this.y.toFixed(1)} l S`);
    this.y -= 1;
  }

  parte(titulo) { this.espaco(44); this.risco(); this.pular(3); this.texto(titulo, { negrito: true }); this.pular(1); }

  bytes() {
    const partes = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
    const inicio = [];
    let posicao = partes[0].length;
    const juntar = (b) => { partes.push(b); posicao += b.length; };
    const objeto = (n, corpo, dados = null) => {
      inicio[n] = posicao;
      juntar(Buffer.from(`${n} 0 obj\n${corpo}\n`, "latin1"));
      if (dados) { juntar(Buffer.from("stream\n")); juntar(dados); juntar(Buffer.from("\nendstream\n")); }
      juntar(Buffer.from("endobj\n"));
    };
    const total = this.paginas.length;
    objeto(1, "<< /Type /Catalog /Pages 2 0 R /Lang (pt-BR) >>");
    objeto(2, `<< /Type /Pages /Count ${total} /Kids [${this.paginas.map((_p, i) => `${6 + i * 2} 0 R`).join(" ")}] >>`);
    objeto(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    objeto(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    objeto(5, `<< /Title (${escrever(this.titulo)}) >>`);
    this.paginas.forEach((linhas, i) => {
      const dados = zlib.deflateSync(Buffer.from(linhas.join("\n"), "latin1"));
      objeto(6 + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.l} ${this.a}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + i * 2} 0 R >>`);
      objeto(7 + i * 2, `<< /Length ${dados.length} /Filter /FlateDecode >>`, dados);
    });
    const n = 6 + total * 2;
    const tabela = posicao;
    juntar(Buffer.from(`xref\n0 ${n}\n0000000000 65535 f \n${Array.from({ length: n - 1 }, (_x, i) => `${String(inicio[i + 1]).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${n} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${tabela}\n%%EOF\n`));
    return Buffer.concat(partes);
  }
}

const AVISO = "Controle interno da loja. Não é documento fiscal.";
const situacaoDe = (l) => (l.situacao === "recebido" ? `Pago: ${PAGAMENTOS[l.recebimento.pagamento]}` : l.situacao === "cancelado" ? "Cancelado" : "Esperando pagamento");
const nomeDoArquivo = (o) => `Nota-${String(o.codigo || o.id).replace(/[^\w-]/g, "")}.pdf`;

function escreverResponsaveis(pdf, lista, recuo = 0) {
  for (const r of lista) pdf.par(`${r.papel}: ${r.quem}`, r.em ? quando(r.em) : "", { tamanho: 8.5, recuo });
}

// A nota de um pedido, com quem foi responsável por cada etapa. linha: { orcamento, situacao, recebimento, separacao, entrega }
function notaDoPedido(linha, { nomeLoja }) {
  const { orcamento: o, recebimento: r } = linha;
  const pdf = new Pdf({ titulo: `Nota ${o.codigo || o.id}` });
  pdf.texto(nomeLoja, { tamanho: 15, negrito: true, centro: true });
  pdf.texto(`Nota do pedido ${o.codigo || `nº ${o.id}`}`, { tamanho: 11, centro: true });
  pdf.texto(quando(o.criado_em), { cinza: true, centro: true });
  if (o.cliente || o.entrega) {
    pdf.parte("Cliente");
    if (o.cliente) pdf.texto(o.cliente);
    const e = o.entrega;
    if (e) {
      const linhas = [e.telefone, [[e.endereco, e.numero].filter(Boolean).join(", "), e.bairro].filter(Boolean).join(" — "), [e.complemento, e.referencia].filter(Boolean).join(" · ")];
      for (const t of linhas.filter(Boolean)) pdf.texto(t);
    }
  }
  pdf.parte("Itens");
  for (const i of o.itens) {
    pdf.par(`${i.quantidade} × ${i.nome}`, reais(i.subtotal_centavos));
    pdf.texto(`${i.descricao_modalidade ? `${i.descricao_modalidade}, ` : ""}${reais(i.preco_centavos)} cada`, { tamanho: 8, cinza: true, recuo: 10 });
  }
  pdf.risco();
  if (o.desconto || (o.entrega && o.entrega.taxa_centavos)) pdf.par("Subtotal", reais(o.subtotal_centavos));
  if (o.desconto) pdf.par("Desconto", `- ${reais(o.desconto.centavos)}`);
  if (o.entrega && o.entrega.taxa_centavos) pdf.par("Taxa de entrega", reais(o.entrega.taxa_centavos));
  pdf.par("Total", reais(r && r.total_centavos !== undefined ? r.total_centavos : o.total_centavos), { tamanho: 13, negrito: true });
  pdf.par("Situação", situacaoDe(linha), { negrito: true });
  if (r && r.recebido_centavos) { pdf.par("Recebido", reais(r.recebido_centavos)); pdf.par("Troco", reais(r.troco_centavos)); }
  if (o.observacao) { pdf.parte("Observação"); pdf.texto(o.observacao); }
  pdf.parte("Responsáveis");
  escreverResponsaveis(pdf, responsaveis(linha));
  pdf.pular(8);
  pdf.texto(AVISO, { tamanho: 7.5, cinza: true, centro: true });
  return { nome: nomeDoArquivo(o), bytes: pdf.bytes() };
}

// Tudo o que a loja fez num dia: totais, quem fez o quê e cada pedido.
function notaDoDia(r, { nomeLoja }) {
  const dia = r.dia.split("-").reverse().join("/");
  const pdf = new Pdf({ largura: 595, altura: 842, margem: 40, titulo: `Pedidos de ${dia}` });
  pdf.texto(nomeLoja, { tamanho: 15, negrito: true });
  pdf.texto(`Relatório do dia ${dia}, das 00:00 às 23:59`, { tamanho: 11 });
  pdf.texto(r.fechado_em ? `Fechado em ${quando(r.fechado_em)}` : "Dia em andamento: os números ainda podem mudar.", { tamanho: 8.5, cinza: true });
  if (r.falha) pdf.texto("Incompleto: só os pedidos deste computador.", { negrito: true });
  pdf.parte("Recebido");
  for (const [forma, nome] of Object.entries(PAGAMENTOS)) pdf.par(`${nome} (${r.resumo.pagamentos[forma].vendas})`, reais(r.resumo.pagamentos[forma].total_centavos));
  pdf.par(`Total (${r.resumo.vendas})`, reais(r.resumo.total_centavos), { tamanho: 12, negrito: true });
  if (r.resumo.desconto_centavos) pdf.par("Descontos dados", reais(r.resumo.desconto_centavos));
  if (r.esperando.pedidos) pdf.par(`Esperando pagamento (${r.esperando.pedidos})`, reais(r.esperando.total_centavos));
  if (r.cancelado.pedidos) pdf.par(`Cancelados (${r.cancelado.pedidos})`, reais(r.cancelado.total_centavos));
  if (r.equipe.length) {
    pdf.parte("Quem fez o quê");
    for (const p of r.equipe) { pdf.texto(p.nome, { negrito: true }); pdf.texto(p.papeis.map((x) => `${x.papel}: ${x.vezes}`).join("  ·  "), { recuo: 10 }); }
  }
  pdf.parte("Todos os pedidos");
  for (const p of r.pedidos) {
    pdf.espaco(60);
    pdf.pular(4);
    pdf.par(`${p.feito_hora}  ${p.origem} ${p.codigo || `nº ${p.id}`}${p.cliente ? ` · ${p.cliente}` : ""}`, reais(p.total_centavos), { negrito: true });
    pdf.texto(`${situacaoDe({ situacao: p.situacao, recebimento: { pagamento: p.pagamento } })}${p.outro_dia ? ` em ${p.outro_dia}` : ""}. ${p.itens.map((i) => `${i.quantidade} × ${i.nome}`).join(", ")}`, { tamanho: 8.5, recuo: 10 });
    escreverResponsaveis(pdf, p.responsaveis, 10);
  }
  pdf.pular(8);
  pdf.texto(AVISO, { tamanho: 7.5, cinza: true });
  return { nome: `Pedidos-${r.dia}.pdf`, bytes: pdf.bytes() };
}

module.exports = { Pdf, notaDoPedido, notaDoDia };
