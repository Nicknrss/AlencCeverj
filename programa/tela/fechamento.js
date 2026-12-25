"use strict";

// Abrir, movimentar e fechar o caixa; e a Área do dono (pedidos do dia e fechamentos). Os números vêm prontos do programa (fechamento.js, fora da pasta tela).

const linhaConta = (texto, valor, classe = "") => el("div", { class: `conta ${classe}` }, el("span", {}, texto), el("span", {}, valor));

function contasDoResumo(resumo) {
  return [...FORMAS.map((f) => linhaConta(`${f.texto} (${resumo.pagamentos[f.valor].vendas})`, formatarReais(resumo.pagamentos[f.valor].total_centavos))),
    el("div", { class: "total" }, el("span", {}, "Total"), el("strong", {}, formatarReais(resumo.total_centavos)))];
}

const textoDaDiferenca = (d) => (d === 0 ? "Sem diferença" : d > 0 ? `Sobrou ${formatarReais(d)}` : `Faltou ${formatarReais(-d)}`);

// ---------- abrir, movimentar e fechar (quem está no caixa) ----------

const MOVIMENTOS = {
  sangria: { nome: "Sangria", texto: "Dinheiro que você tira da gaveta para guardar.", motivo: "Motivo (opcional)" },
  suprimento: { nome: "Suprimento", texto: "Dinheiro que você põe na gaveta, como troco.", motivo: "De onde veio (opcional)" },
  saida: { nome: "Saída", texto: "Gasto pago com o dinheiro da gaveta.", motivo: "O que foi pago", obrigatorio: true },
};

// Janela que pede um valor em dinheiro. Devolve true se confirmou.
function pedirDinheiro({ titulo, descricao, campo, botao, motivo = null, motivoObrigatorio = false, confirmar }) {
  return new Promise((resolver) => {
    let feito = false;
    const valor = el("input", { class: "campo campo-dinheiro", type: "text", inputMode: "decimal", maxLength: 12, autocomplete: "off", placeholder: "0,00" });
    const porque = el("input", { class: "campo", type: "text", maxLength: 120, autocomplete: "off" });
    abrirModal({
      titulo, descricao,
      corpo: el("div", { class: "formulario" }, el("div", { class: "grade" }, rotulo(campo, valor, { classe: "c6", obrigatorio: true }), motivo ? rotulo(motivo, porque, { classe: "c6", obrigatorio: motivoObrigatorio }) : null)),
      acoes: [{ texto: "Voltar" }, {
        texto: botao, principal: true, textoEsperando: "Salvando…",
        aoClicar: async (modal) => {
          const reais = lerReais(valor.value);
          if (reais === null) throw new Error("Digite o valor. Se não há nada, digite 0.");
          await confirmar(Math.round(reais * 100), porque.value);
          feito = true;
          modal.fechar();
        },
      }],
      aoFechar: () => resolver(feito),
    });
  });
}

async function abrirCaixa() {
  let nota = { falha: "" };
  const ok = await pedirDinheiro({ titulo: "Abrir o caixa", descricao: `Conte o dinheiro que já está na gaveta. O seu nome, o horário e o valor ficam registrados${NO_TELEFONE ? "" : " e saem numa nota"}.`, campo: "Dinheiro na gaveta agora (R$)", botao: "Abrir o caixa", confirmar: async (centavos) => { nota = await window.loja.abrirCaixa(centavos); } });
  if (ok) { aviso(nota.falha ? `Caixa aberto, mas a nota não imprimiu: ${nota.falha}` : nota.semNota ? "Caixa aberto." : "Caixa aberto. Nota impressa.", Boolean(nota.falha)); await atualizarCaixa(); }
  return ok;
}

// Venda direta feita em Vendas: usa o caixa deste computador
async function conferirCaixaDaqui() {
  const ler = async () => { filaCaixa = { ...filaCaixa, aberto: await window.loja.situacaoDoCaixa() }; };
  await ler();
  if (!(await garantirCaixaAberto())) return false;
  await ler();           // em Vendas a fila não se atualiza sozinha
  return true;
}

// Aberto e com a pessoa certa: se outra está no caixa, oferece a troca.
async function garantirCaixaAberto() {
  const { aberto } = filaCaixa;
  if (!aberto || !aberto.abertura) return abrirCaixa();
  return !aberto.operador || aberto.operador.codigo === pessoa.codigo || trocarUsuario({ euMesmo: true });
}

// ---------- trocar quem está no caixa ----------

const MOTIVOS_DA_TROCA = [{ valor: "Intervalo", texto: "Intervalo" }, { valor: "Almoço", texto: "Almoço" }, { valor: "Fim do turno", texto: "Fim do turno" }, { valor: "", texto: "Outro" }];
const duracao = (minutos) => (minutos < 60 ? `${minutos} min` : `${Math.floor(minutos / 60)}h${String(minutos % 60).padStart(2, "0")}`);
const minutosDesde = (iso) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));

// euMesmo: quem já entrou com o código assume o caixa. O tempo de quem saiu conta até a pessoa voltar.
function trocarUsuario({ euMesmo = false } = {}) {
  const { operador, ausentes } = filaCaixa.aberto;
  return new Promise((resolver) => {
    let feito = false;
    let motivo = null;
    const codigo = el("input", { class: "campo", type: "text", autocomplete: "off", maxLength: 10, placeholder: "Ex.: 002" });
    const senha = el("input", { class: "campo", type: "password", autocomplete: "off", placeholder: "Senha" });
    const outro = el("input", { class: "campo", type: "text", autocomplete: "off", maxLength: 60 });
    const campoOutro = rotulo("Qual motivo?", outro, { classe: "c6", obrigatorio: true });
    campoOutro.hidden = true;
    const porque = el("div", { class: "rotulo c6" }, el("span", {}, `Por que ${operador.nome} está saindo?`), segmentado(MOTIVOS_DA_TROCA, null, (v) => { motivo = v; campoOutro.hidden = v !== ""; if (v === "") outro.focus(); }));
    const volta = el("p", { class: "c6 mensagem info", role: "status" });
    const atualizar = () => {
      const quem = euMesmo ? pessoa.codigo : codigo.value;
      const ausente = ausentes.find((a) => a.quem.codigo === quem);
      volta.hidden = !ausente;
      if (ausente) volta.textContent = `${ausente.quem.nome} está voltando: ${ausente.motivo.toLowerCase()} de ${duracao(minutosDesde(ausente.de))}.`;
      porque.hidden = Boolean(ausente);
      campoOutro.hidden = Boolean(ausente) || motivo !== "";
    };
    codigo.addEventListener("input", () => { codigo.value = codigo.value.toUpperCase(); atualizar(); });
    atualizar();
    abrirModal({
      titulo: euMesmo ? `${operador.nome} está no caixa` : "Trocar usuário do caixa",
      descricao: euMesmo ? `Para continuar, ${pessoa.nome} assume o caixa.` : `Agora: ${operador.nome}. A troca e o horário vão para o relatório do dono.`,
      corpo: el("div", { class: "formulario" }, el("div", { class: "grade" }, euMesmo ? null : [rotulo("Quem vai ficar (código)", codigo, { classe: "c3", obrigatorio: true }), rotulo("Senha", senha, { classe: "c3", obrigatorio: true })], volta, porque, campoOutro)),
      acoes: [{ texto: "Voltar" }, {
        texto: euMesmo ? "Assumir o caixa" : "Trocar", principal: true, textoEsperando: "Trocando…",
        aoClicar: async (modal) => {
          pessoa = await window.loja.trocarCaixa({ credenciais: euMesmo ? undefined : { codigo: codigo.value, senha: senha.value }, motivo: motivo === "" ? outro.value : motivo });
          feito = true;
          modal.fechar();
          assumirPedidos();
          mostrarMenu();
          aviso(`${pessoa.nome} está no caixa.`);
          await atualizarCaixa();
        },
      }],
      aoFechar: () => resolver(feito),
    });
  });
}

async function movimentarCaixa(tipo) {
  if (!(await garantirCaixaAberto())) return;
  const m = MOVIMENTOS[tipo];
  const ok = await pedirDinheiro({ titulo: m.nome, descricao: m.texto, campo: "Valor (R$)", botao: `Registrar ${m.nome.toLowerCase()}`, motivo: m.motivo, motivoObrigatorio: m.obrigatorio,
    confirmar: (centavos, motivo) => window.loja.movimentarCaixa({ tipo, centavos, motivo }) });
  if (ok) { aviso(`${m.nome} registrada.`.replace("Suprimento registrada", "Suprimento registrado")); await atualizarCaixa(); }
}

// Às cegas: a pessoa só conta a gaveta. O que deveria ter e a diferença vão para o dono.
async function fecharCaixa() {
  if (!(await garantirCaixaAberto())) return;
  const esperando = filaCaixa.linhas.filter((l) => l.situacao === "esperando").length;
  const ok = await pedirDinheiro({
    titulo: "Fechar o caixa", campo: "Dinheiro contado na gaveta (R$)", botao: "Fechar o caixa", confirmar: window.loja.fecharCaixa,
    descricao: `Conte todo o dinheiro da gaveta. O relatório vai para o dono.${esperando ? ` ${esperando === 1 ? "Há 1 pedido esperando; ele continua" : `Há ${esperando} pedidos esperando; eles continuam`} na fila.` : ""}`,
  });
  if (ok) { aviso("Caixa fechado. O relatório foi para o dono."); await atualizarCaixa(); }
}

// ---------- relatórios (só o dono) ----------

const parteDoRelatorio = (titulo, ...linhas) => el("section", { class: "contas" }, el("h3", {}, titulo), linhas.flat(3));

function parteRecebido(r) {
  return parteDoRelatorio("Recebido", linhaConta("Vendas", String(r.vendas)), contasDoResumo(r), r.desconto_centavos ? linhaConta("Descontos dados", formatarReais(r.desconto_centavos)) : null, r.taxa_centavos ? linhaConta("Taxas de entrega, já no total", formatarReais(r.taxa_centavos)) : null);
}

function partesDoResumo(r) {
  const grupo = (g) => linhaConta(`${g.nome} (${plural(g.vendas, "venda", "vendas")})`, formatarReais(g.total_centavos));
  return [parteDoRelatorio("Por vendedor", r.vendedores.map(grupo)), parteDoRelatorio("Por origem", r.origens.map(grupo)),
    parteDoRelatorio("Produtos vendidos", r.produtos.map((p) => linhaConta(`${p.quantidade}× ${p.nome} (${p.descricao})`, formatarReais(p.total_centavos))))];
}

function mostrarFechamento(f) {
  const m = f.totais_movimentos;
  abrirModal({
    titulo: `Fechamento nº ${f.numero} · ${f.computador}`,
    descricao: `Aberto ${formatarData(f.abertura.em)} por ${f.abertura.quem}. Fechado ${formatarData(f.em)} por ${f.quem}.`,
    corpo: el("div", { class: "relatorio-caixa" },
      parteDoRelatorio("Dinheiro na gaveta",
        linhaConta("Abertura", formatarReais(f.abertura.centavos)),
        f.anterior_centavos !== null && f.anterior_centavos !== f.abertura.centavos ? linhaConta("No fechamento anterior ficou", formatarReais(f.anterior_centavos), "erro-texto") : null,
        linhaConta("+ Vendas em dinheiro", formatarReais(f.resumo.pagamentos.dinheiro.total_centavos)), linhaConta("+ Suprimentos", formatarReais(m.suprimento)),
        linhaConta("− Sangrias", formatarReais(m.sangria)), linhaConta("− Saídas", formatarReais(m.saida)),
        linhaConta("Deveria ter", formatarReais(f.esperado_centavos)), linhaConta("Contado", formatarReais(f.contado_centavos)),
        el("div", { class: `total ${f.diferenca_centavos ? "erro-texto" : ""}` }, el("span", {}, "Diferença"), el("strong", {}, textoDaDiferenca(f.diferenca_centavos)))),
      f.turnos && f.turnos.length > 1 ? parteDoRelatorio("Quem ficou no caixa", f.turnos.map((t) => linhaConta(`${formatarHora(t.de)} às ${formatarHora(t.ate)} · ${t.quem.nome} · ${duracao(t.minutos)} · ${plural(t.vendas, "venda", "vendas")}`, formatarReais(t.total_centavos)))) : null,
      f.ausencias && f.ausencias.length ? parteDoRelatorio("Intervalos e ausências", f.ausencias.map((a) => linhaConta(`${a.quem.nome} · ${a.motivo} · ${formatarHora(a.de)}${a.ate ? ` às ${formatarHora(a.ate)}` : ""} · ficou ${a.substituto.nome}`, a.ate ? duracao(a.minutos) : "Não voltou"))) : null,
      f.movimentos.length ? parteDoRelatorio("Sangrias, suprimentos e saídas", f.movimentos.map((x) => linhaConta([formatarHora(x.em), MOVIMENTOS[x.tipo].nome, x.motivo, x.quem].filter(Boolean).join(" · "), formatarReais(x.centavos)))) : null,
      parteRecebido(f.resumo),
      partesDoResumo(f.resumo),
      f.recebimentos && f.recebimentos.length ? parteDoRelatorio("Notas", f.recebimentos.map((r) => el("div", { class: "conta" },
        el("span", {}, el("strong", {}, r.codigo || `nº ${r.id}`), ` ${[formatarHora(r.em), r.cliente, NOME_FORMA[r.pagamento]].filter(Boolean).join(" · ")}`, el("div", { class: "fraco pequeno" }, [`Vendeu: ${r.vendedor}`, r.quem ? `Recebeu: ${r.quem}` : ""].filter(Boolean).join(" · "))),
        el("span", { class: "conta-nota" }, formatarReais(r.total_centavos), botaoNota(r.uid))))) : null),
    acoes: [{ texto: "Fechar" }, NO_TELEFONE ? null : { texto: "Imprimir relatório", principal: true, textoEsperando: "Imprimindo…", aoClicar: () => window.loja.imprimirFechamento(f.uid) }].filter(Boolean),
  });
}

async function carregarFechamentos() {
  const { falha, daLoja, fechamentos } = await window.loja.listarFechamentos();
  if (parteDono !== "fechamentos") return;
  notaDoDono(falha, daLoja, "fechamentos");
  const ver = async (f) => mostrarFechamento(await window.loja.obterFechamento(f.uid));
  substituir(document.getElementById("lista-fechamentos"), fechamentos.length ? fechamentos.map((f) => el("tr", {},
    el("td", {}, el("strong", {}, formatarData(f.em)), el("div", { class: "fraco pequeno" }, `nº ${f.numero} · ${f.computador}`)),
    el("td", {}, f.quem), el("td", { class: "num" }, f.vendas), el("td", { class: "num" }, el("strong", {}, formatarReais(f.total_centavos))),
    el("td", {}, el("span", { class: `etiqueta ${f.diferenca_centavos ? "perigo" : "ok"}` }, textoDaDiferenca(f.diferenca_centavos))),
    el("td", { class: "num" }, el("button", { type: "button", class: "botao-link", onclick: comAviso(() => ver(f)) }, "Ver relatório")))) : linhaVazia(6, "Nenhum caixa fechado ainda."));
}

let parteDono = "pedidos";
function notaDoDono(falha, daLoja, oQue) {
  const nota = document.getElementById("relatorio-nota");
  nota.hidden = daLoja && !falha;
  nota.textContent = falha ? `Lista incompleta: só os ${oQue} deste computador. ${falha}` : `Sem o chatbot ligado na loja, aqui aparecem só os ${oQue} deste computador.`;
}

async function abrirAreaDoDono(parte = parteDono) {
  parteDono = parte;
  document.querySelectorAll("[data-dono]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.dono === parte)));
  document.getElementById("dono-pedidos").hidden = parte !== "pedidos";
  document.getElementById("dono-dia").hidden = parte !== "pedidos";
  document.getElementById("dono-fechamentos").hidden = parte !== "fechamentos";
  document.getElementById("dono-dias").hidden = parte !== "dias";
  document.getElementById("relatorio-periodo").hidden = parte !== "pedidos";
  campoDia.value = campoDia.value || diaDeHoje();
  await { pedidos: carregarPedidosDaLoja, dias: carregarDias, fechamentos: carregarFechamentos }[parte]();
}

// os relatórios diários: cada um fecha sozinho à meia-noite
async function carregarDias() {
  const { falha, daLoja, dias } = await window.loja.diasFechados();
  if (parteDono !== "dias") return;
  const nota = document.getElementById("relatorio-nota");
  nota.hidden = daLoja && !falha;
  nota.textContent = falha ? `Não consegui buscar os dias fechados. ${falha}` : "Ligue o chatbot na loja: é ele que fecha e guarda o relatório de cada dia, à meia-noite.";
  const ver = (dia) => { campoDia.value = dia; return abrirAreaDoDono("pedidos"); };
  substituir(document.getElementById("lista-dias"), dias.length ? dias.map((d) => el("tr", {},
    el("td", {}, el("strong", {}, d.dia.split("-").reverse().join("/"))),
    el("td", { class: "num" }, d.pedidos), el("td", { class: "num" }, d.vendas), el("td", { class: "num" }, el("strong", {}, formatarReais(d.total_centavos))),
    el("td", { class: "num" }, el("button", { type: "button", class: "botao-link", onclick: comAviso(() => ver(d.dia)) }, "Ver relatório")))) : linhaVazia(5, "Nenhum dia fechado ainda. O primeiro fecha à meia-noite."));
}

document.getElementById("botao-fechar-caixa").addEventListener("click", comAviso(fecharCaixa));
document.querySelectorAll("[data-dono]").forEach((b) => b.addEventListener("click", comAviso(() => abrirAreaDoDono(b.dataset.dono))));

// ---------- pedidos do dia (só o dono) ----------

const campoDia = document.getElementById("dia-relatorio");
const diaDeHoje = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-"); };

async function carregarPedidosDaLoja() {
  const dia = campoDia.value;
  const r = await window.loja.pedidosDoDia(dia);
  if (dia !== campoDia.value || parteDono !== "pedidos") return;            // mudou o dia enquanto buscava
  notaDoDono(r.falha, r.daLoja, "pedidos");
  document.getElementById("relatorio-periodo").textContent = r.deLonge && !r.enviado_em ? "A loja ainda não enviou o relatório deste dia." : r.deLonge && !r.fechado_em ? `Última mudança enviada pela loja: ${formatarData(r.enviado_em)}.` : r.fechado_em ? `Das 00:00 às 23:59. Fechado em ${formatarData(r.fechado_em)}.` : dia === diaDeHoje() ? "Desde as 00:00. Fecha sozinho às 23:59." : "Das 00:00 às 23:59.";
  for (const id of ["botao-imprimir-dia", "botao-nota-dia"]) document.getElementById(id).disabled = !r.pedidos.length;
  const situacao = (p) => (p.situacao === "recebido" ? el("span", { class: "etiqueta ok" }, `Pago: ${NOME_FORMA[p.pagamento]}${p.outro_dia ? ` em ${p.outro_dia}` : ""}`) : p.situacao === "cancelado" ? el("span", { class: "etiqueta perigo" }, "Cancelado") : el("span", { class: "etiqueta alerta" }, "Esperando"));
  substituir(document.getElementById("relatorio-pedidos"), r.pedidos.length ? r.pedidos.map((p) => el("tr", {},
    el("td", {}, el("strong", {}, `${p.origem} ${p.codigo || `nº ${p.id}`}`), el("div", { class: "fraco pequeno" }, [p.feito_hora, p.computador].filter(Boolean).join(" · "))),
    el("td", {}, p.cliente || "Sem nome", p.responsaveis.length ? el("dl", { class: "responsaveis" }, p.responsaveis.map((x) => el("div", {}, el("dt", {}, x.papel), el("dd", {}, x.quem, x.hora ? el("span", { class: "fraco" }, ` ${x.hora}`) : null)))) : el("div", { class: "fraco pequeno" }, p.vendedor)),
    el("td", {}, p.itens.map((i) => el("div", {}, `${i.quantidade}× ${i.nome} (${i.descricao})`))),
    el("td", { class: "num" }, el("strong", {}, formatarReais(p.total_centavos)), el("div", {}, situacao(p)), r.deLonge ? null : botaoNota(p.uid)))) : linhaVazia(4, "Nenhum pedido neste dia."));
  substituir(document.getElementById("relatorio-resumo"),
    parteDoRelatorio("Pedidos do dia", linhaConta("Todos", String(r.pedidos.length)),
      linhaConta(`Esperando pagamento (${r.esperando.pedidos})`, formatarReais(r.esperando.total_centavos)), linhaConta(`Cancelados (${r.cancelado.pedidos})`, formatarReais(r.cancelado.total_centavos))),
    r.equipe.length ? parteDoRelatorio("Quem fez o quê", r.equipe.map((p) => linhaConta(p.nome, p.papeis.map((x) => `${x.papel}: ${x.vezes}`).join(" · "), "conta-equipe"))) : null,
    parteRecebido(r.resumo), r.resumo.vendas ? partesDoResumo(r.resumo) : null);
}

campoDia.addEventListener("change", comAviso(carregarPedidosDaLoja));
document.getElementById("botao-imprimir-dia").hidden = NO_TELEFONE;
document.getElementById("botao-nota-dia").addEventListener("click", comAviso(() => window.loja.abrirNotaDoDia(campoDia.value)));
document.getElementById("botao-imprimir-dia").addEventListener("click", comAviso(() => window.loja.imprimirPedidosDoDia(campoDia.value)));
