// Relatório de vendas (só o dono vê) e a pergunta de como terminou a conversa. Usa as ferramentas de app.js.
"use strict";

const PERIODOS = { hoje: "Hoje", semana: "Últimos 7 dias", mes: "Este mês", anterior: "Mês passado" };
const ORDENS = { valor: "Valor vendido", vendas: "Número de vendas", acerto: "Aproveitamento" };
const MINIMO_ACERTO = 5;     // com menos que isso, o aproveitamento não diz muito
let periodo = "mes";
let ordemVendas = "valor";

function limites(nome) {
  const h = new Date();
  const dia = (a, m, d) => new Date(a, m, d).getTime();
  const [a, m, d] = [h.getFullYear(), h.getMonth(), h.getDate()];
  return { hoje: [dia(a, m, d), dia(a, m, d + 1)], semana: [dia(a, m, d - 6), dia(a, m, d + 1)], mes: [dia(a, m, 1), dia(a, m + 1, 1)], anterior: [dia(a, m - 1, 1), dia(a, m, 1)] }[nome];
}

const acertoDe = (v) => (v.vendas + v.perdidas ? v.vendas / (v.vendas + v.perdidas) : 0);
const porcento = (v) => (v.vendas + v.perdidas ? `${Math.round(acertoDe(v) * 100)}%` : "sem dados");
const contagem = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function ordenarEquipe(equipe) {
  const bastante = (v) => Number(v.vendas + v.perdidas >= MINIMO_ACERTO);
  const comparar = {
    valor: (a, b) => b.valor_centavos - a.valor_centavos || b.vendas - a.vendas,
    vendas: (a, b) => b.vendas - a.vendas || b.valor_centavos - a.valor_centavos,
    acerto: (a, b) => bastante(b) - bastante(a) || acertoDe(b) - acertoDe(a) || b.vendas - a.vendas,
  }[ordemVendas];
  return [...equipe].sort((a, b) => comparar(a, b) || a.nome.localeCompare(b.nome));
}

function fichaVendedor(v, lugar) {
  const motivos = Object.entries(v.motivos).sort((a, b) => b[1] - a[1]);
  const dado = (titulo, valor) => el("div", {}, el("dt", {}, titulo), el("dd", { class: "num" }, valor));
  return el("article", { class: `quadro ficha${lugar === 1 ? " primeiro" : ""}` },
    el("div", { class: "linha" }, el("h3", { class: "cresce" }, lugar ? `${lugar}º ${v.nome}` : "Robô, sozinho"), lugar === 1 ? el("span", { class: "etiqueta ok" }, icone("trophy", "p"), "Melhor do período") : null),
    el("dl", { class: "dados" }, dado("Vendido", reais(v.valor_centavos)), dado("Vendas", String(v.vendas)), dado("Não vendeu", String(v.perdidas)), dado("Aproveitamento", porcento(v)), dado("Média por venda", v.vendas ? reais(Math.round(v.valor_centavos / v.vendas)) : "sem dados")),
    motivos.length ? el("p", { class: "fraco" }, `Por que não vendeu: ${motivos.map(([m, n]) => `${m} (${n})`).join(", ")}`) : null);
}

function baixarRelatorio(r) {
  // nome de cliente vem do WhatsApp: não pode virar fórmula na planilha
  const celula = (v) => { const t = String(v ?? "").replace(/"/g, '""'); return `"${/^[=+\-@\t\r]/.test(t) ? "'" : ""}${t}"`; };
  const linhas = [["Data", "Hora", "Cliente", "Vendedor", "Resultado", "Motivo", "Valor"], ...r.linhas.map((l) => {
    const d = new Date(l.em);
    return [d.toLocaleDateString("pt-BR"), d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }), l.cliente, l.vendedor || "Robô", l.vendeu ? "Vendeu" : "Não vendeu", l.motivo, l.vendeu ? (l.valor_centavos / 100).toFixed(2).replace(".", ",") : ""];
  })];
  const url = URL.createObjectURL(new Blob([`\ufeff${linhas.map((l) => l.map(celula).join(";")).join("\r\n")}`], { type: "text/csv" }));
  el("a", { href: url, download: `vendas-${periodo}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function desenharRelatorio() {
  if (parteLoja !== "vendedores") return desenharLoja();
  const pedida = periodo;
  const [de, ate] = limites(periodo);
  const r = await pedir(`/api/relatorio?de=${de}&ate=${ate}`);
  if (tela !== "relatorio" || pedida !== periodo) return;
  const escolher = (rotuloTexto, valor, opcoes, mudar) => { const s = el("select", { class: "campo" }, Object.entries(opcoes).map(([v, t]) => el("option", { value: v, selected: v === valor }, t))); s.addEventListener("change", () => { mudar(s.value); tentar(desenharRelatorio); }); return el("label", { class: "rotulo" }, rotuloTexto, s); };
  const equipe = ordenarEquipe(r.equipe);
  const temVenda = equipe.length && equipe[0].vendas > 0;
  const caixa = document.getElementById("tela");
  caixa.replaceChildren(el("header", { class: "topo" }, el("h1", { class: "cresce" }, "Vendas"), r.linhas.length ? botaoIcone("download", "Baixar planilha", async () => baixarRelatorio(r), "vazado") : null), abasDoDono(),
    el("div", { class: "relatorio" },
      el("div", { class: "filtros" }, escolher("Período", periodo, PERIODOS, (v) => { periodo = v; }), escolher("Ordenar por", ordemVendas, ORDENS, (v) => { ordemVendas = v; })),
      el("section", { class: "resumo", "aria-label": "Total" }, el("p", {}, el("strong", { class: "grande num" }, reais(r.total.valor_centavos)), el("span", {}, `${contagem(r.total.vendas, "venda", "vendas")}, ${contagem(r.total.perdidas, "não foi para frente", "não foram para frente")}`))),
      el("h2", {}, "Vendedores"),
      equipe.length ? el("div", { class: "fichas" }, equipe.map((v, i) => fichaVendedor(v, temVenda ? i + 1 : i + 2))) : el("p", { class: "nota" }, icone("users"), "Crie um acesso para cada vendedor em Ajustes > Quem usa o painel. Se todos usarem o mesmo, não dá para saber quem vendeu."),
      ordemVendas === "acerto" ? el("p", { class: "fraco" }, `Quem tem menos de ${MINIMO_ACERTO} atendimentos no período fica no fim.`) : null,
      r.robo.vendas + r.robo.perdidas ? fichaVendedor(r.robo, 0) : null,
      r.linhas.length ? [el("h2", {}, "Últimos resultados"), el("ul", { class: "resultados" }, r.linhas.slice(0, 40).map((l) => el("li", {},
        el("div", { class: "linha" }, el("strong", { class: "cresce" }, l.cliente), l.vendeu ? el("strong", { class: "num" }, reais(l.valor_centavos)) : el("span", { class: "etiqueta alerta" }, l.motivo)),
        el("p", { class: "fraco" }, `${l.vendedor || "Robô"} · ${new Date(l.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`))))] : el("p", { class: "fraco" }, "Nenhum resultado neste período."),
      el("p", { class: "fraco" }, "A venda é de quem assumiu a conversa ou mandou o orçamento. Só aprovar um pedido que o robô fez sozinho não conta para o vendedor. Cliente que some por 24 horas no meio do pedido conta como \"Parou de responder\".")));
}

// devolve null se a pessoa desistiu de concluir
function perguntarResultado(c, motivos) {
  if (c.vendaRegistrada) return Promise.resolve({ resultado: "nenhum" });
  return new Promise((resolver) => {
    let resposta = null;
    const opcao = (valor, texto) => el("label", { class: "escolha" }, el("input", { type: "radio", name: "resultado", value: valor, required: true, onchange: () => mostrar(valor) }), el("span", {}, texto));
    const valor = el("input", { class: "campo", inputMode: "decimal", autocomplete: "off", placeholder: "0,00", value: c.total ? (c.total / 100).toFixed(2).replace(".", ",") : "" });
    const motivo = el("select", { class: "campo" }, el("option", { value: "" }, "Escolha"), motivos.map((m) => el("option", { value: m }, m)));
    const blocoValor = el("label", { class: "rotulo", hidden: true }, "Valor da venda (R$)", valor);
    const blocoMotivo = el("label", { class: "rotulo", hidden: true }, "Por que não vendeu", motivo);
    let escolhido = "";
    function mostrar(v) { escolhido = v; blocoValor.hidden = v !== "vendeu"; valor.required = v === "vendeu"; blocoMotivo.hidden = v !== "nao_vendeu"; motivo.required = v === "nao_vendeu"; }
    const janela = el("dialog", { "aria-label": "Como terminou?" }, el("form", { onsubmit: (e) => {
      e.preventDefault();
      const limpo = valor.value.replace(/[^\d,.]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
      if (escolhido === "vendeu" && !(Number(limpo) > 0)) { aviso("Digite o valor da venda.", true); return; }
      resposta = { resultado: escolhido, motivo: motivo.value, valor: escolhido === "vendeu" ? Math.round(Number(limpo) * 100) : undefined };
      janela.close();
    } }, el("h2", {}, "Como terminou?"), el("fieldset", { class: "resultado" }, el("legend", { class: "so-leitor" }, "Resultado"), opcao("vendeu", "Vendi"), opcao("nao_vendeu", "Não vendi"), opcao("nenhum", "Não era venda")), blocoValor, blocoMotivo,
    el("div", { class: "linha" }, el("button", { type: "button", class: "botao", onclick: () => janela.close() }, "Voltar"), el("button", { class: "botao principal" }, "Concluir"))));
    janela.addEventListener("close", () => { janela.remove(); resolver(resposta); });
    document.body.append(janela);
    janela.showModal();
  });
}
