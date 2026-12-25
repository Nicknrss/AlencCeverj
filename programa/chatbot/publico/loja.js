// Vendas > Pedidos do dia e Caixa: a loja toda, para o dono ver de qualquer lugar. Usa as ferramentas de app.js.
"use strict";

let parteLoja = "vendedores";
let diaLoja = "";
let fechamentoAberto = null;
const FORMAS_LOJA = { pix: "Pix", dinheiro: "Dinheiro", cartao: "Cartão" };
const dataHoraLoja = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const soHora = (iso) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const tempoLoja = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`);
const contaLoja = (nome, valor, classe = "") => el("div", { class: `linha ${classe}` }, el("span", {}, nome), el("strong", { class: "num" }, valor));
const quadroLoja = (titulo, ...linhas) => el("section", { class: "quadro" }, el("h3", {}, titulo), el("div", { class: "contas" }, ...linhas));
const diferencaLoja = (c) => el("span", { class: `etiqueta ${c ? "perigo" : "ok"}` }, c === 0 ? "Sem diferença" : `${c > 0 ? "Sobrou" : "Faltou"} ${reais(Math.abs(c))}`);

function abasDoDono() {
  const aba = (nome, texto) => el("button", { type: "button", "aria-pressed": String(parteLoja === nome), onclick: () => { parteLoja = nome; fechamentoAberto = null; tentar(desenharRelatorio); } }, texto);
  return el("div", { class: "abas tres", role: "group", "aria-label": "O que ver" }, aba("vendedores", "Chatbot"), aba("dia", "Pedidos do dia"), aba("caixa", "Caixa"));
}

// quem respondeu por cada etapa do pedido
const linhaResponsaveis = (lista) => el("p", { class: "fraco responsaveis" }, lista.map((r) => el("span", {}, `${r.papel}: `, el("strong", {}, r.quem), r.em ? ` ${r.hora || soHora(r.em)}` : "")));
const linkPdf = (href, texto) => el("a", { class: "nota-pdf", href, target: "_blank", rel: "noreferrer" }, icone("download", "p"), texto);

const hojeLoja = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-"); };

function quadrosDoResumo(r) {
  return [
    quadroLoja("Recebido", ...Object.entries(FORMAS_LOJA).map(([f, nome]) => contaLoja(`${nome} (${r.pagamentos[f].vendas})`, reais(r.pagamentos[f].total_centavos))), contaLoja("Total", reais(r.total_centavos), "total")),
    r.vendedores.length ? quadroLoja("Por vendedor", ...r.vendedores.map((v) => contaLoja(`${v.nome} (${contagem(v.vendas, "venda", "vendas")})`, reais(v.total_centavos)))) : null,
    r.origens.length ? quadroLoja("Por origem", ...r.origens.map((v) => contaLoja(`${v.nome} (${contagem(v.vendas, "venda", "vendas")})`, reais(v.total_centavos)))) : null,
    r.produtos.length ? quadroLoja("Produtos vendidos", ...r.produtos.map((p) => contaLoja(`${p.quantidade}× ${p.nome} (${p.descricao})`, reais(p.total_centavos)))) : null,
  ];
}

async function desenharLoja() {
  const parte = parteLoja;
  const corpo = parte === "dia" ? await montarDia() : await montarCaixa();
  if (tela !== "relatorio" || parte !== parteLoja || !corpo) return;
  document.getElementById("tela").replaceChildren(el("header", { class: "topo" }, el("h1", { class: "cresce" }, "Vendas")), abasDoDono(), el("div", { class: "relatorio" }, ...corpo));
}

async function montarDia() {
  diaLoja = diaLoja || hojeLoja();
  const pedido = diaLoja;
  const [r, dias] = await Promise.all([pedir(`/api/loja/dia?dia=${pedido}`), pedir("/api/loja/dias")]);
  const verDia = (dia) => { diaLoja = dia; tentar(desenharRelatorio); };
  const porExtenso = (dia) => dia.split("-").reverse().join("/");
  if (pedido !== diaLoja) return null;
  const campo = el("input", { class: "campo", type: "date", value: pedido, max: hojeLoja() });
  campo.addEventListener("change", () => { if (campo.value) verDia(campo.value); });
  const situacao = (p) => (p.situacao === "recebido" ? el("span", { class: "etiqueta ok" }, `Pago: ${FORMAS_LOJA[p.pagamento]}${p.outro_dia ? ` em ${p.outro_dia}` : ""}`) : p.situacao === "cancelado" ? el("span", { class: "etiqueta perigo" }, "Cancelado") : el("span", { class: "etiqueta alerta" }, "Esperando"));
  return [el("div", { class: "filtros" }, el("label", { class: "rotulo" }, "Dia", campo), r.pedidos.length ? linkPdf(`/api/loja/dia.pdf?dia=${pedido}`, "PDF do dia") : null),
    el("p", { class: "fraco" }, r.fechado_em ? `Das 00:00 às 23:59. Fechado em ${dataHoraLoja(r.fechado_em)}.` : pedido === hojeLoja() ? "Desde as 00:00. Fecha sozinho às 23:59." : "Das 00:00 às 23:59."),
    dias.length ? el("details", { class: "dias-fechados" }, el("summary", {}, `Dias fechados (${dias.length})`),
      el("ul", { class: "resultados" }, dias.map((x) => el("li", {}, el("button", { type: "button", class: "fechamento-botao", onclick: () => verDia(x.dia) },
        el("div", { class: "linha" }, el("strong", { class: "cresce" }, porExtenso(x.dia)), el("span", { class: "fraco" }, contagem(x.vendas, "venda", "vendas")), el("strong", { class: "num" }, reais(x.total_centavos)))))))) : null,
    el("section", { class: "resumo", "aria-label": "Total" }, el("p", {}, el("strong", { class: "grande num" }, reais(r.resumo.total_centavos)), el("span", {}, [contagem(r.resumo.vendas, "venda paga", "vendas pagas"), r.esperando.pedidos ? `${contagem(r.esperando.pedidos, "esperando", "esperando")} (${reais(r.esperando.total_centavos)})` : "", r.cancelado.pedidos ? contagem(r.cancelado.pedidos, "cancelado", "cancelados") : ""].filter(Boolean).join(", ")))),
    r.pedidos.length ? el("div", { class: "fichas" }, ...[...(r.resumo.vendas ? quadrosDoResumo(r.resumo) : []),
      r.equipe.length ? quadroLoja("Quem fez o quê", ...r.equipe.map((p) => el("div", {}, el("strong", {}, p.nome), el("p", { class: "fraco" }, p.papeis.map((x) => `${x.papel}: ${x.vezes}`).join(", "))))) : null].filter(Boolean)) : null,
    el("h2", {}, "Todos os pedidos"),
    r.pedidos.length ? el("ul", { class: "resultados" }, [...r.pedidos].reverse().map((p) => el("li", {},
      el("div", { class: "linha" }, el("strong", { class: "cresce" }, `${p.origem} ${p.codigo || `nº ${p.id}`}${p.cliente ? ` · ${p.cliente}` : ""}`), situacao(p), el("strong", { class: "num" }, reais(p.total_centavos))),
      el("p", {}, p.itens.map((i) => `${i.quantidade}× ${i.nome} (${i.descricao})`).join(", ")),
      el("p", { class: "fraco" }, [p.feito_hora, p.computador].filter(Boolean).join(" · ")),
      linhaResponsaveis(p.responsaveis),
      linkPdf(`/api/loja/nota/${encodeURIComponent(p.uid)}`, "Nota em PDF")))) : el("p", { class: "fraco" }, "Nenhum pedido neste dia.")].filter(Boolean);
}

async function montarCaixa() {
  if (fechamentoAberto) return montarFechamento(await pedir(`/api/loja/fechamentos/${fechamentoAberto}`));
  const lista = await pedir("/api/loja/fechamentos");
  return [lista.length ? el("ul", { class: "resultados" }, lista.map((f) => el("li", {}, el("button", { type: "button", class: "fechamento-botao", onclick: () => { fechamentoAberto = f.uid; tentar(desenharRelatorio); } },
    el("div", { class: "linha" }, el("strong", { class: "cresce" }, dataHoraLoja(f.em)), diferencaLoja(f.diferenca_centavos), el("strong", { class: "num" }, reais(f.total_centavos))),
    el("p", { class: "fraco" }, `${f.quem} · ${f.computador} · ${contagem(f.vendas, "venda", "vendas")}`))))) : el("p", { class: "fraco" }, "Nenhum caixa fechado ainda.")];
}

function montarFechamento(f) {
  const nomes = { sangria: "Sangria", suprimento: "Suprimento", saida: "Saída" };
  return [el("div", { class: "linha" }, el("button", { type: "button", class: "botao", onclick: () => { fechamentoAberto = null; tentar(desenharRelatorio); } }, "Voltar"), el("h2", { class: "cresce" }, `Fechamento nº ${f.numero}`), diferencaLoja(f.diferenca_centavos)),
    el("p", { class: "fraco" }, `${f.computador}. Aberto ${dataHoraLoja(f.abertura.em)} por ${f.abertura.quem}. Fechado ${dataHoraLoja(f.em)} por ${f.quem}.`),
    el("div", { class: "fichas" }, ...[
      quadroLoja("Dinheiro na gaveta", contaLoja("Abertura", reais(f.abertura.centavos)), contaLoja("+ Vendas em dinheiro", reais(f.resumo.pagamentos.dinheiro.total_centavos)), contaLoja("+ Suprimentos", reais(f.totais_movimentos.suprimento)), contaLoja("− Sangrias", reais(f.totais_movimentos.sangria)), contaLoja("− Saídas", reais(f.totais_movimentos.saida)), contaLoja("Deveria ter", reais(f.esperado_centavos), "total"), contaLoja("Contado", reais(f.contado_centavos))),
      f.turnos && f.turnos.length > 1 ? quadroLoja("Quem ficou no caixa", ...f.turnos.map((t) => contaLoja(`${soHora(t.de)} às ${soHora(t.ate)} · ${t.quem.nome}`, reais(t.total_centavos)))) : null,
      f.ausencias && f.ausencias.length ? quadroLoja("Intervalos e ausências", ...f.ausencias.map((a) => contaLoja(`${a.quem.nome} · ${a.motivo} · ficou ${a.substituto.nome}`, a.ate ? tempoLoja(a.minutos) : "Não voltou"))) : null,
      f.movimentos.length ? quadroLoja("Sangrias, suprimentos e saídas", ...f.movimentos.map((m) => contaLoja([soHora(m.em), nomes[m.tipo], m.motivo, m.quem].filter(Boolean).join(" · "), reais(m.centavos)))) : null,
      ...quadrosDoResumo(f.resumo)].filter(Boolean))];
}
