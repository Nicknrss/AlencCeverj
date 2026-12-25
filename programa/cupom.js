// Cupons para a impressora térmica (Elgin i9, bobina 80 mm). NÃO é documento fiscal.
//
//   - NOTA DO CLIENTE: itens, total, quem atendeu e o QR Code do Pix com o valor.
//   - COMANDA DE ENTREGA (televendas): cliente, telefone, endereço, itens, total, pagamento/troco.
//
// O cupom é montado primeiro como uma lista de linhas { estilo, texto } (fácil de testar);
// depois vira bytes ESC/POS (a "língua" da impressora) ou HTML (para o PDF de 80 mm).

"use strict";

const { reais, dataBrasil, quemAtendeu, enderecoCompleto, textoPagamento, PAGAMENTOS } = require("./orcamentos.js");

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
  const versao = orcamento.versao || 1;
  if (orcamento.codigo) linhas.push({ estilo: "grande", texto: `Código ${orcamento.codigo}` });
  if (versao > 1) linhas.push({ estilo: "negrito", texto: `CORRIGIDO (versão ${versao}): vale no lugar do anterior` });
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
  const pago = orcamento.caixa && orcamento.caixa.situacao === "recebido" ? orcamento.caixa.recebimento : null;
  if (pago) {
    linhas.push({ estilo: "titulo", texto: `PAGO: ${PAGAMENTOS[pago.pagamento].toUpperCase()}` });
    if (pago.troco_centavos) linhas.push({ estilo: "normal", texto: esquerdaDireita(`Recebido ${reais(pago.recebido_centavos)}`, `Troco ${reais(pago.troco_centavos)}`) });
  }
  const mostrarPix = !pago && pix && (!orcamento.entrega || orcamento.entrega.pagamento === "pix");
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

// PAPEL DO GALPÃO: o que juntar, sem preço por item, com um quadrinho para conferir. Vai com a mercadoria para o caixa.
// correcao: o papel anterior já tinha saído; diz o que tirar e o que pôr.
function linhasDaSeparacao(orcamento, { nomeLoja, correcao = null, titulo = "SEPARAÇÃO - LEVAR AO CAIXA" }) {
  const e = orcamento.entrega;
  const linhas = [];
  cabecalho(linhas, orcamento, nomeLoja, titulo);
  if (orcamento.origem === "whatsapp") linhas.push({ estilo: "negrito", texto: "PEDIDO DO WHATSAPP" });
  if (orcamento.computador) linhas.push({ estilo: "normal", texto: `Computador: ${orcamento.computador}`.slice(0, COLUNAS) });
  for (const parte of dividir(orcamento.cliente || "Cliente sem nome", COLUNAS / 2)) linhas.push({ estilo: "grande", texto: parte });
  if (e) for (const parte of dividir(`Destino: ${enderecoCompleto(e)}`, COLUNAS)) linhas.push({ estilo: "negrito", texto: parte });
  if (correcao) {
    linhas.push({ estilo: "normal", texto: "-".repeat(COLUNAS) });
    linhas.push({ estilo: "titulo", texto: "PEDIDO CORRIGIDO" });
    linhas.push({ estilo: "centro", texto: "Jogue fora o papel anterior" });
    for (const [nome, itens] of [["TIRAR", correcao.tirar], ["PÔR", correcao.colocar]]) {
      for (const i of itens) for (const parte of dividir(`${nome}: ${i.quantidade} x ${i.descricao_modalidade} ${i.nome}`, COLUNAS)) linhas.push({ estilo: "negrito", texto: parte });
    }
    if (!correcao.tirar.length && !correcao.colocar.length) linhas.push({ estilo: "negrito", texto: "Os produtos são os mesmos." });
    linhas.push({ estilo: "normal", texto: "-".repeat(COLUNAS) });
    linhas.push({ estilo: "negrito", texto: "COMO FICA:" });
  } else linhas.push({ estilo: "normal", texto: "-".repeat(COLUNAS) });
  for (const item of orcamento.itens) {
    linhas.push({ estilo: "grande", texto: `[ ] ${item.quantidade} x ${item.descricao_modalidade}`.slice(0, COLUNAS / 2) });
    for (const parte of dividir(`${item.nome} (cód. ${item.codigo})`, COLUNAS - 4)) linhas.push({ estilo: "negrito", texto: `    ${parte}` });
  }
  linhas.push({ estilo: "normal", texto: "-".repeat(COLUNAS) });
  linhas.push({ estilo: "titulo", texto: `TOTAL ${reais(orcamento.total_centavos)}` });
  blocoDeObservacao(linhas, orcamento);
  linhas.push({ estilo: "normal", texto: "" });
  linhas.push({ estilo: "normal", texto: "Separado por: " + "_".repeat(COLUNAS - 14) });
  return linhas;
}

const cupomDaSeparacao = (orcamento, opcoes) => ({ nome: "separacao", titulo: "Separação do galpão", linhas: linhasDaSeparacao(orcamento, opcoes) });

// ---------- relatórios ----------

const { MOVIMENTOS } = require("./fechamento.js");

function folha(titulo, nomeLoja) {
  const linhas = [];
  const normal = (texto) => linhas.push({ estilo: "normal", texto });
  const par = (a, b) => normal(esquerdaDireita(a.slice(0, COLUNAS - b.length - 1), b));
  const parte = (texto) => { normal("-".repeat(COLUNAS)); linhas.push({ estilo: "negrito", texto }); };
  if (nomeLoja) linhas.push({ estilo: "titulo", texto: nomeLoja });
  linhas.push({ estilo: "centro", texto: titulo });
  normal("-".repeat(COLUNAS));
  return { linhas, normal, par, parte };
}

function parteRecebido(r, { linhas, par, parte }) {
  parte("RECEBIDO");
  for (const [forma, nome] of Object.entries(PAGAMENTOS)) par(`${nome} (${r.pagamentos[forma].vendas})`, reais(r.pagamentos[forma].total_centavos));
  linhas.push({ estilo: "titulo", texto: `TOTAL ${reais(r.total_centavos)}` });
  par("Vendas", String(r.vendas));
  if (r.desconto_centavos) par("Descontos dados", reais(r.desconto_centavos));
  if (r.taxa_centavos) par("Taxas de entrega", reais(r.taxa_centavos));
}

function parteDetalhes(r, { normal, par, parte }) {
  parte("POR VENDEDOR");
  for (const v of r.vendedores) par(`${v.nome} (${v.vendas})`, reais(v.total_centavos));
  parte("POR ORIGEM");
  for (const v of r.origens) par(`${v.nome} (${v.vendas})`, reais(v.total_centavos));
  parte("PRODUTOS VENDIDOS");
  for (const p of r.produtos) { for (const l of dividir(p.nome, COLUNAS)) normal(l); par(`  ${p.quantidade} x ${p.descricao}`, reais(p.total_centavos)); }
}

const duracao = (minutos) => (minutos < 60 ? `${minutos} min` : `${Math.floor(minutos / 60)}h${String(minutos % 60).padStart(2, "0")}`);

// Sai ao abrir o caixa: quem abriu, a função, quando e com quanto.
function cupomDaAbertura({ abertura, computador = "" }, { nomeLoja }) {
  const { linhas, normal, par } = folha("ABERTURA DO CAIXA", nomeLoja);
  const em = new Date(abertura.em);
  par("Data", em.toLocaleDateString("pt-BR"));
  par("Horário", em.toLocaleTimeString("pt-BR"));
  par("Aberto por", abertura.operador ? abertura.operador.nome : abertura.quem);
  if (abertura.operador) par("Usuário", abertura.operador.codigo);
  if (abertura.cargo) par("Função", abertura.cargo);
  if (computador) par("Computador", computador);
  normal("-".repeat(COLUNAS));
  normal("Dinheiro na gaveta:");
  linhas.push({ estilo: "titulo", texto: reais(abertura.centavos) });
  normal("");
  normal("Assinatura: " + "_".repeat(COLUNAS - 12));
  return { nome: "abertura", titulo: "Abertura do caixa", linhas };
}

function cupomDoFechamento(f, { nomeLoja }) {
  const papel = folha(`FECHAMENTO DO CAIXA nº ${f.numero}`, nomeLoja);
  const { linhas, normal, par, parte } = papel;
  par("Aberto em", dataBrasil(f.abertura.em).replace(",", ""));
  par("Fechado em", dataBrasil(f.em).replace(",", ""));
  for (const p of dividir(`Aberto por: ${f.abertura.quem}`, COLUNAS)) normal(p);
  for (const p of dividir(`Fechado por: ${f.quem}`, COLUNAS)) normal(p);
  if (f.computador) normal(`Computador: ${f.computador}`.slice(0, COLUNAS));
  parteRecebido(f.resumo, papel);
  parte("DINHEIRO NA GAVETA");
  par("Abertura", reais(f.abertura.centavos));
  par("+ Vendas em dinheiro", reais(f.resumo.pagamentos.dinheiro.total_centavos));
  par("+ Suprimentos", reais(f.totais_movimentos.suprimento));
  par("- Sangrias", reais(f.totais_movimentos.sangria));
  par("- Saídas", reais(f.totais_movimentos.saida));
  par("Deveria ter", reais(f.esperado_centavos));
  par("Contado", reais(f.contado_centavos));
  linhas.push({ estilo: "negrito", texto: f.diferenca_centavos ? esquerdaDireita(f.diferenca_centavos > 0 ? "SOBROU" : "FALTOU", reais(Math.abs(f.diferenca_centavos))) : "Conferido: sem diferença" });
  const hora = (iso) => dataBrasil(iso).slice(-5);
  if (f.turnos && f.turnos.length > 1) {
    parte("QUEM FICOU NO CAIXA");
    for (const t of f.turnos) par(`${hora(t.de)} às ${hora(t.ate)} ${t.quem.nome}`, `${duracao(t.minutos)} / ${reais(t.total_centavos)}`);
  }
  if (f.ausencias && f.ausencias.length) {
    parte("INTERVALOS E AUSÊNCIAS");
    for (const a of f.ausencias) {
      par(`${a.quem.nome} - ${a.motivo}`, a.ate ? duracao(a.minutos) : "não voltou");
      normal(`  ${hora(a.de)}${a.ate ? ` às ${hora(a.ate)}` : ""}, ficou ${a.substituto.nome}`.slice(0, COLUNAS));
    }
  }
  if (f.movimentos.length) {
    parte("SANGRIAS, SUPRIMENTOS E SAÍDAS");
    for (const m of f.movimentos) {
      par(`${dataBrasil(m.em).slice(-5)} ${MOVIMENTOS[m.tipo]}`, reais(m.centavos));
      for (const p of dividir([m.motivo, m.quem].filter(Boolean).join(" - "), COLUNAS - 2)) normal(`  ${p}`);
    }
  }
  parteDetalhes(f.resumo, papel);
  normal("");
  normal("Assinatura: " + "_".repeat(COLUNAS - 12));
  return { nome: "fechamento", titulo: "Fechamento do caixa", linhas };
}

// Todos os pedidos do dia, para o dono.
function cupomDoDia(r, { nomeLoja }) {
  const papel = folha(`RELATÓRIO DO DIA ${r.dia.split("-").reverse().join("/")}`, nomeLoja);
  const { linhas, normal, par, parte } = papel;
  if (r.falha) for (const l of dividir("INCOMPLETO: só os pedidos deste computador.", COLUNAS)) linhas.push({ estilo: "negrito", texto: l });
  normal(r.fechado_em ? "Das 00:00 às 23:59. Dia fechado." : "Das 00:00 às 23:59. Dia em andamento.");
  par("Pedidos", String(r.pedidos.length));
  if (r.esperando.pedidos) par(`Esperando pagamento (${r.esperando.pedidos})`, reais(r.esperando.total_centavos));
  if (r.cancelado.pedidos) par(`Cancelados (${r.cancelado.pedidos})`, reais(r.cancelado.total_centavos));
  parteRecebido(r.resumo, papel);
  parteDetalhes(r.resumo, papel);
  if (r.equipe.length) {
    parte("QUEM FEZ O QUÊ");
    for (const p of r.equipe) { linhas.push({ estilo: "negrito", texto: p.nome.slice(0, COLUNAS) }); for (const x of p.papeis) par(`  ${x.papel}`, String(x.vezes)); }
  }
  parte("TODOS OS PEDIDOS");
  for (const p of r.pedidos) {
    par(`${p.feito_hora} ${p.origem} ${p.codigo || p.id} ${p.cliente || p.vendedor}`, reais(p.total_centavos));
    normal(`  ${p.situacao === "recebido" ? `Pago: ${PAGAMENTOS[p.pagamento]}${p.outro_dia ? ` em ${p.outro_dia}` : ""}` : p.situacao === "cancelado" ? "CANCELADO" : "Esperando pagamento"}`);
    for (const x of p.responsaveis) for (const l of dividir(`${x.papel}: ${x.quem}`, COLUNAS - 4)) normal(`    ${l}`);
  }
  return { nome: "dia", titulo: "Pedidos do dia", linhas };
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

module.exports = {
  cupomDoDia, cupomDoFechamento, cupomDaAbertura, cupomDaSeparacao, COLUNAS, linhasDaNota, linhasDaComanda, cuponsDo, escpos, html, cp860 };
