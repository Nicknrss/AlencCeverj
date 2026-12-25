"use strict";

// Aba Caixa: os orçamentos dos vendedores e do chatbot chegam aqui sozinhos, de qualquer computador da loja.
// O caixa confere, escolhe como a pessoa pagou e recebe. Também cuida da tela inicial e do menu de cada pessoa.

const FORMAS = [{ valor: "pix", texto: "Pix" }, { valor: "dinheiro", texto: "Dinheiro" }, { valor: "cartao", texto: "Cartão" }];
const NOME_FORMA = Object.fromEntries(FORMAS.map((f) => [f.valor, f.texto]));
let pessoa = null;                 // quem entrou pela tela inicial: { nome, codigo, cargo, telas }
let vendaDireta = false;           // sem vendedor: gera e já abre para receber
let filaCaixa = { falha: "", computador: "", linhas: [], aberto: null };
let esperandoNoCaixa = null;       // quais já apareceram, para avisar só dos novos
let filaDesenhada = "";

// ---------- tela inicial: quem abre o quê ----------

const SEM_CODIGO = ["configuracoes"];      // a área protegida pede código e senha lá dentro
const abre = (nome) => (pessoa ? pessoa.telas : SEM_CODIGO).includes(nome);
// em Vendas, quem também pode ficar no caixa recebe na hora o que ele mesmo vendeu
const podeReceberAqui = () => Boolean(pessoa) && abre("consulta") && (pessoa.todas || []).includes("caixa");
const caixaSoRecebe = () => Boolean(pessoa) && !abre("consulta");      // cargo Caixa: todo orçamento é venda direta

function mostrarMenu() {
  document.querySelectorAll(".nav button").forEach((b) => { b.hidden = b.dataset.tela !== "inicio" && !abre(b.dataset.tela); });
  esperandoNoCaixa = null;
  filaDesenhada = "";
  document.getElementById("tipo-venda").hidden = !abre("televendas");
  if (!carrinho.length) vendaDireta = caixaSoRecebe();
  else if (vendaDireta && abre("consulta") && !abre("caixa")) { vendaDireta = false; atendente = vendedorDaqui(); }      // saiu do Caixa e foi vender
  desenharOrcamento();
  mostrarQuemEsta();
}

async function sairDaPessoa() {
  pessoa = null;
  esquecerPainel();
  await window.loja.sairDaPessoa();
  mostrarMenu();
  mostrarQuemUsa();
}

// quem entrou em Vendas é o vendedor dos orçamentos feitos aqui
function vendedorDaqui() {
  if (!pessoa || !abre("consulta")) return null;
  const { nome, codigo, cargo, descontoProprio } = pessoa;
  return { nome, codigo, cargo, descontoProprio };
}

// Outra pessoa entrou e havia um pedido começado: ele passa para quem está em Vendas agora.
function assumirPedidos() {
  const vendedor = vendedorDaqui();
  if (!vendedor) return;
  if (atendente && atendente.codigo !== vendedor.codigo) {
    if (corrigindo) { esvaziarOrcamento(); return; }      // a correção era de outra pessoa
    atendente = vendedor;
    if (desconto && desconto.proprio) desconto = null;
    salvarCarrinho();
  }
  if (televenda.atendente && televenda.atendente.codigo !== vendedor.codigo) {
    if (televenda.corrigindo) televenda = PEDIDO_VAZIO();
    delete document.getElementById("televenda-formulario").dataset.montado;
    televenda.atendente = vendedor;
    guardarTelevenda();
  }
}

// "trocar": outro vendedor assume. Devolve null se desistiu.
async function trocarVendedor() {
  if (!vendedorDaqui()) return pedirEntrada();         // no caixa: só põe o vendedor nesta venda
  const novo = await pedirEntrada({ conferir: (credenciais) => window.loja.entrarNaTela("consulta", credenciais) });
  if (!novo) return null;
  pessoa = novo;
  mostrarMenu();
  return vendedorDaqui();
}

// Início: a pessoa continua dentro até clicar em Sair ou outra pessoa entrar.
async function voltarAoInicio() {
  pessoa = await window.loja.voltarAoInicio();
  mostrarQuemUsa();
}

const PARTES = { consulta: "Vendas", televendas: "Vendas", chatbot: "Vendas", meus: "Vendas", caixa: "Caixa", galpao: "Galpão", relatorio: "Área do dono", historico: "Histórico", estoque: "Estoque", produtos: "Produtos", configuracoes: "Configurações" };

// Em todas as telas: quem está neste computador ou telefone, e em qual parte
function mostrarQuemEsta() {
  const caixa = document.getElementById("quem-usa");
  caixa.hidden = !pessoa || telaAtual === "inicio";
  if (!caixa.hidden) substituir(caixa, icone("pessoa"), el("strong", {}, pessoa.nome), el("span", {}, [...new Set([pessoa.cargo, PARTES[telaAtual === "consulta" && document.body.dataset.direta ? "caixa" : telaAtual]])].filter(Boolean).join(" · ")));
}

function mostrarQuemUsa() {
  const caixa = document.getElementById("inicio-pessoa");
  caixa.hidden = !pessoa;
  if (pessoa) substituir(caixa, el("span", {}, "Usando: ", el("strong", {}, pessoa.nome), ` (${pessoa.cargo})`), el("button", { type: "button", class: "botao-link", onclick: comAviso(sairDaPessoa) }, "Sair"));
}

async function abrirPeloInicio(nome) {
  // programa novo: sem proprietário ninguém tem código, então nenhuma senha serviria
  if (nome !== "configuracoes" && !(await window.loja.estadoAdmin()).temProprietario) {
    aviso("Primeiro uso: cadastre o proprietário aqui, ou ligue este computador à loja.");
    nome = "configuracoes";
  }
  if (nome === "relatorio") {
    const dono = await pedirCredenciais({ titulo: "Área do dono", descricao: "Só o dono: código e senha.", botao: "Abrir", confirmar: window.loja.entrarComoDono });
    if (!dono) return;
    pessoa = dono;
  } else if (pessoa && (pessoa.todas || []).includes(nome)) {
    pessoa = await window.loja.mudarDeLugar(nome);
    assumirPedidos();
  } else if (!SEM_CODIGO.includes(nome) && !(pessoa && abre(nome))) {
    const nova = await pedirEntrada({ descricao: pessoa ? `${pessoa.nome} não abre esta parte. Entre com outro usuário.` : "Você continua dentro até clicar em Sair.", conferir: (credenciais) => window.loja.entrarNaTela(nome, credenciais) });
    if (!nova) return;
    pessoa = nova;
    assumirPedidos();
  }
  mostrarMenu();
  await mostrarTela(nome === "consulta" ? ultimaVenda : nome);
  atualizarCaixa().catch((erro) => aviso(erroDoPrograma(erro), true));
}

// ---------- fila ----------

async function atualizarCaixa() {
  const contar = (qual, n) => { const c = document.getElementById(`contador-${qual}`); c.textContent = n; c.hidden = !n; };
  const recebe = Boolean(pessoa) && abre("caixa");
  const separa = Boolean(pessoa) && abre("galpao");
  if (!recebe && !separa) return;
  const deQuem = pessoa;
  const fila = await window.loja.filaDoCaixa();
  if (deQuem !== pessoa) return;           // voltou ao início enquanto buscava
  filaCaixa = fila;
  const esperando = filaCaixa.linhas.filter((l) => l.situacao === "esperando");
  const separar = filaCaixa.linhas.filter(paraSeparar);
  // quem recebe é avisado do que chega no caixa; quem só separa, do que chega no galpão
  const meus = recebe ? esperando : separar;
  const onde = recebe ? "caixa" : "galpão";
  const novos = esperandoNoCaixa ? meus.filter((l) => !esperandoNoCaixa.has(chaveDaLinha(l))) : [];
  // com a rede fora do ar a lista vem incompleta: não esquece os que já tinham aparecido
  if (!filaCaixa.falha || !esperandoNoCaixa) esperandoNoCaixa = new Set(meus.map(chaveDaLinha));
  if (novos.length) aviso(novos.length === 1 ? `${(novos[0].orcamento.versao || 1) > 1 ? "Corrigido" : "Chegou"} no ${onde}: ${nomeDaLinha(novos[0])}, ${formatarReais(novos[0].orcamento.total_centavos)}.` : `Chegaram ${novos.length} orçamentos no ${onde}.`);
  document.getElementById("texto-voltar-caixa").textContent = `Voltar aos pedidos${esperando.length ? ` (${esperando.length})` : ""}`;
  contar("caixa", recebe ? esperando.length : 0);
  contar("galpao", separa ? separar.length : 0);
  desenharFila();
}

function desenharFila() {
  if (telaAtual !== "caixa" && telaAtual !== "galpao") return;
  const versao = JSON.stringify([telaAtual, filaCaixa, document.getElementById("caixa-busca").value, document.getElementById("caixa-dias").value, new Date().toDateString(), filaCaixa.aberto && filaCaixa.aberto.ausentes.length ? Math.floor(Date.now() / 60000) : 0]);      // o tempo do intervalo anda
  if (versao === filaDesenhada) return;          // nada mudou: não mexe no que a pessoa está lendo ou clicando
  filaDesenhada = versao;
  if (telaAtual === "caixa") desenharCaixa(); else desenharGalpao();
}

const chaveDaLinha = (l) => `${l.uid} ${l.orcamento.versao || 1}`;      // corrigido avisa de novo
const nomeDaLinha = ({ orcamento: o }) => `${o.origem === "whatsapp" ? "WhatsApp " : ""}${o.codigo || `nº ${o.id}`}${o.cliente ? ` · ${o.cliente}` : ""}`;

function abrirTelaCaixa() {
  filaDesenhada = "";
  if (telaAtual === "caixa" && TEM_TECLADO) buscaDoCaixa.focar();      // pronto para bipar o próximo
  desenharFila();
  atualizarCaixa().catch((erro) => aviso(erroDoPrograma(erro), true));
}

function desenharCaixa() {
  const procura = normalizar(document.getElementById("caixa-busca").value.trim());
  const dias = document.getElementById("caixa-dias").value;
  const hoje = new Date().toDateString();

  const falha = document.getElementById("caixa-falha");
  falha.hidden = !filaCaixa.falha;
  falha.textContent = filaCaixa.falha ? `Só aparecem os orçamentos deste computador. ${filaCaixa.falha}` : "";

  const eDeHoje = (iso) => Boolean(iso) && new Date(iso).toDateString() === hoje;
  const esperando = filaCaixa.linhas.filter((l) => l.situacao === "esperando").sort((a, b) => a.orcamento.criado_em.localeCompare(b.orcamento.criado_em));
  const achados = esperando.filter((l) => {
    const o = l.orcamento;
    return (dias === "todos" || eDeHoje(o.criado_em)) && (!procura || String(o.id) === procura.replace(/^#/, "") || normalizar(o.codigo || "").startsWith(procura) || normalizar(`${o.cliente || ""} ${o.atendente ? o.atendente.nome : ""}`).includes(procura));
  });
  const escondidos = esperando.length - achados.length;
  substituir(document.getElementById("caixa-fila"),
    achados.map(cartaoDoCaixa),
    achados.length ? null : el("div", { class: "vazio-grande" }, icone("caixa"), el("h2", {}, filaCaixa.assumir ? "Assuma o caixa para ver os orçamentos" : procura ? "Nenhum orçamento encontrado" : "Nenhum orçamento esperando"),
      el("p", {}, filaCaixa.assumir ? "Só quem está no caixa vê os orçamentos dos outros vendedores." : procura ? "Confira o código ou o nome." : "Os orçamentos dos vendedores e do chatbot aparecem aqui sozinhos.")),
    !procura && dias !== "todos" && escondidos ? el("p", { class: "fraco pequeno" }, `${escondidos === 1 ? "Há mais 1 orçamento" : `Há mais ${escondidos} orçamentos`} de outros dias. Escolha "Todos os dias" para ver.`) : null);

  if (filaCaixa.aberto) desenharCaixaAberto(filaCaixa.aberto);
}

// O caixa deste computador, desde a abertura. Sem totais: quem fecha conta a gaveta sem saber quanto deveria ter.
function desenharCaixaAberto({ abertura, operador, ausentes, trocas, movimentos, recebimentos }) {
  const ontem = document.getElementById("caixa-ontem");
  ontem.hidden = !abertura || new Date(abertura.em).toDateString() === new Date().toDateString();
  if (!ontem.hidden) ontem.textContent = `O caixa de ${new Date(abertura.em).toLocaleDateString("pt-BR")} ainda não foi fechado. Clique em "Fechar o caixa" para separar os dias.`;
  document.getElementById("botao-fechar-caixa").hidden = !abertura;
  document.getElementById("caixa-titulo").textContent = abertura ? "Caixa aberto" : "Caixa fechado";
  const linhas = [...recebimentos.map((r) => ({ em: r.em, nome: `${r.origem} ${r.codigo || `nº ${r.id}`}${r.cliente ? ` · ${r.cliente}` : ""}`, valor: r.total_centavos, texto: `${NOME_FORMA[r.pagamento]} · ${r.vendedor}`, uid: r.uid })),
    ...trocas.map((t) => ({ em: t.em, nome: `${t.para.nome} assumiu o caixa`, texto: t.motivo === "Voltou" ? "Voltou" : `${t.de.nome}: ${t.motivo.toLowerCase()}` })),
    ...movimentos.map((m) => ({ em: m.em, nome: MOVIMENTOS[m.tipo].nome, valor: m.tipo === "suprimento" ? m.centavos : -m.centavos, texto: [m.motivo, m.quem].filter(Boolean).join(" · ") }))].sort((a, b) => b.em.localeCompare(a.em));
  substituir(document.getElementById("caixa-recebidos"), abertura ? [
    el("p", { class: "fraco pequeno caixa-totais" }, `Aberto às ${formatarHora(abertura.em)} por ${abertura.quem}, com ${formatarReais(abertura.centavos)}. `, NO_TELEFONE ? null : el("button", { type: "button", class: "botao-link", onclick: comAviso(async () => { await window.loja.imprimirAbertura(); aviso("Nota de abertura impressa."); }) }, "Imprimir a nota")),
    operador ? el("div", { class: "atendente caixa-operador" }, el("span", {}, "No caixa: ", el("strong", {}, operador.nome)), window.loja.telefone ? null : el("button", { type: "button", class: "botao-link", onclick: comAviso(() => trocarUsuario({ euMesmo: operador.codigo !== pessoa.codigo })) }, operador.codigo === pessoa.codigo ? "Trocar usuário" : "Assumir o caixa")) : null,
    ausentes.map((a) => el("p", { class: "fraco pequeno caixa-totais" }, `${a.quem.nome} saiu às ${formatarHora(a.de)}: ${a.motivo.toLowerCase()}, ${duracao(minutosDesde(a.de))}.`)),
    el("div", { class: "caixa-movimentos" }, Object.entries(MOVIMENTOS).map(([tipo, m]) => el("button", { type: "button", class: "botao botao-secundario", title: m.texto, onclick: comAviso(() => movimentarCaixa(tipo)) }, m.nome))),
    linhas.length ? linhas.map((l) => el("article", { class: "pedido" },
      el("div", { class: "pedido-topo" }, el("strong", {}, l.nome), l.valor === undefined ? null : el("strong", {}, formatarReais(l.valor))),
      el("div", { class: "pedido-linha fraco pequeno" }, el("span", {}, `${formatarHora(l.em)} · ${l.texto}`), l.uid && NO_TELEFONE ? botaoNota(l.uid) : l.uid ? botaoImprimirCaixa(l.uid, "botao-link", "Imprimir") : null))) : el("p", { class: "fraco vazio-pedidos" }, "Nada recebido ainda."),
  ] : el("div", { class: "vazio-pedidos caixa-fechado" }, el("p", {}, "Para receber, abra o caixa e diga quanto dinheiro há na gaveta."), el("button", { type: "button", class: "botao botao-principal", onclick: comAviso(abrirCaixa) }, "Abrir o caixa")));
}

function botaoImprimirCaixa(uid, classe, texto) {
  const botao = el("button", { type: "button", class: classe }, texto);
  botao.addEventListener("click", async () => {
    botao.disabled = true;
    try { await window.loja.imprimirDoCaixa(uid); } catch (erro) { aviso(erroDoPrograma(erro), true); } finally { botao.disabled = false; }
  });
  return botao;
}

function origemDaLinha({ orcamento: o }) {
  if (o.origem === "whatsapp") return el("span", { class: "etiqueta ok" }, "WhatsApp");
  if (o.tipo === "televenda") return el("span", { class: "etiqueta destaque" }, "Entrega");
  return el("span", { class: "etiqueta" }, o.direta || (o.atendente && o.atendente.codigo === "CAIXA") ? "Venda direta" : "Orçamento");
}

function detalhesDaLinha({ orcamento: o }) {
  const quem = o.atendente ? (o.origem === "whatsapp" ? `Aprovado por ${o.atendente.nome}` : `Feito por ${o.atendente.nome}`) : "";
  // cada computador tem a sua numeração: o nome dele diz de qual é o nº
  const outro = o.computador && o.computador !== filaCaixa.computador ? `computador ${o.computador}` : "";
  return [formatarData(o.criado_em), quem, outro].filter(Boolean).join(" · ");
}

const nomeDeQuemSepara = (l) => (l.separacao && l.separacao.quem ? l.separacao.quem.nome : "galpão");

function cartaoDoCaixa(linha) {
  const o = linha.orcamento;
  const [cor, separacao] = linha.correcao ? ["alerta", "O galpão está corrigindo"] : { separando: ["alerta", `Separando: ${nomeDeQuemSepara(linha)}`], pronto: ["ok", `Separado por ${nomeDeQuemSepara(linha)}`] }[linha.separacao && linha.separacao.estado] || ["", "Aguardando o galpão"];
  return el("article", { class: "cartao caixa-item" },
    el("div", { class: "caixa-dados" },
      el("div", { class: "caixa-nome" }, el("strong", { class: "codigo-orcamento" }, o.codigo || `nº ${o.id}`), origemDaLinha(linha), el("strong", { class: "caixa-cliente" }, o.cliente || "Sem nome"),
        o.versao > 1 ? el("span", { class: "etiqueta destaque" }, "Corrigido") : null, o.galpao ? el("span", { class: `etiqueta ${cor}` }, separacao) : null),
      el("p", {}, o.itens.map((i) => `${i.quantidade}× ${i.nome} (${i.descricao_modalidade})`).join(", ")),
      el("p", { class: "fraco pequeno" }, [detalhesDaLinha(linha), !o.entrega ? "" : o.entrega.pagamento ? `vai pagar em ${NOME_FORMA[o.entrega.pagamento].toLowerCase()}` : "perguntar a forma de pagamento"].filter(Boolean).join(" · "))),
    el("div", { class: "caixa-acoes" }, el("strong", { class: "caixa-valor" }, formatarReais(o.total_centavos)),
      el("button", { type: "button", class: "botao botao-principal", onclick: comAviso(() => receberOrcamento(linha)) }, "Receber"),
      el("button", { type: "button", class: "botao-link", onclick: () => tirarDaFila(linha) }, "Tirar da fila")));
}

async function receberOrcamento(linha) {
  if (!(await garantirCaixaAberto())) return;
  const o = linha.orcamento;
  let forma = (o.entrega && o.entrega.pagamento) || null;
  let comNota = !NO_TELEFONE && Boolean(preferenciasTela.impressoraCupom && preferenciasTela.imprimirAoGerar);      // só o que já vem marcado
  const valor = el("input", { class: "campo campo-dinheiro", type: "text", inputMode: "decimal", maxLength: 12, autocomplete: "off", placeholder: reaisParaCampo(o.total_centavos / 100) });
  const troco = el("div", { class: "conta caixa-troco", role: "status" });
  const campoValor = rotulo("Valor que a pessoa entregou (R$)", valor, { classe: "c6", dica: "Deixe vazio se for o valor certo." });
  const atualizar = () => {
    campoValor.hidden = forma !== "dinheiro";
    let falta = null;
    try { const c = Math.round((lerReais(valor.value) || 0) * 100); if (c && forma === "dinheiro") falta = c - o.total_centavos; } catch { falta = null; }
    troco.hidden = falta === null;
    if (falta !== null) { troco.classList.toggle("erro-texto", falta < 0); substituir(troco, el("span", {}, falta < 0 ? "Falta" : "Troco"), el("strong", {}, formatarReais(Math.abs(falta)))); }
  };
  valor.addEventListener("input", atualizar);
  const conta = (texto, centavos) => el("div", { class: "conta" }, el("span", {}, texto), el("span", {}, formatarReais(centavos)));
  atualizar();
  abrirModal({
    titulo: `Receber ${nomeDaLinha(linha)}`,
    descricao: o.observacao || undefined,
    corpo: el("div", { class: "formulario" },
      el("div", { class: "contas" }, o.itens.map((i) => conta(`${i.quantidade}× ${i.nome} (${i.descricao_modalidade})`, i.subtotal_centavos)),
        o.desconto ? conta(`Desconto, autorizado por ${o.desconto.autorizado_por}`, -o.desconto.centavos) : null,
        o.entrega && o.entrega.taxa_centavos ? conta("Taxa de entrega", o.entrega.taxa_centavos) : null,
        el("div", { class: "total" }, el("span", {}, "Total"), el("strong", {}, formatarReais(o.total_centavos)))),
      el("div", { class: "grade" }, el("div", { class: "rotulo c6" }, el("span", {}, "Como a pessoa pagou?"), segmentado(FORMAS, forma, (v) => { forma = v; atualizar(); if (v === "dinheiro") valor.focus(); })), campoValor,
        NO_TELEFONE ? el("p", { class: "c6 fraco pequeno" }, "A nota fica guardada e aparece no fechamento do dono.") : el("div", { class: "rotulo c6" }, el("span", {}, "Imprimir a nota?"), segmentado([{ valor: true, texto: "Sim" }, { valor: false, texto: "Não" }], comNota, (v) => { comNota = v; }))),
      troco),
    acoes: [{ texto: "Voltar" }, {
      texto: "Confirmar recebimento", principal: true, textoEsperando: "Recebendo…",
      aoClicar: async (modal) => {
        if (!forma) throw new Error("Escolha como a pessoa pagou.");
        const recebidoCentavos = forma === "dinheiro" ? Math.round((lerReais(valor.value) || 0) * 100) : 0;
        const pronto = await window.loja.receberNoCaixa(linha.uid, { pagamento: forma, recebidoCentavos, versao: o.versao || 1 });
        modal.fechar();
        const { troco_centavos: t } = pronto.recebimento;
        aviso(`Recebido: ${formatarReais(o.total_centavos)} em ${NOME_FORMA[forma].toLowerCase()}${t ? `. Troco: ${formatarReais(t)}` : ""}.`);
        await atualizarCaixa();
        if (comNota) await window.loja.imprimirDoCaixa(linha.uid).catch((erro) => aviso(`Recebido, mas não imprimiu: ${erroDoPrograma(erro)}`, true));
      },
    }],
  });
}

async function tirarDaFila(linha) {
  try {
    const foi = await pedirCredenciais({
      titulo: `Tirar ${nomeDaLinha(linha)} da fila?`, descricao: "Precisa do código e da senha do gerente ou do dono. O pedido continua no histórico.", botao: "Tirar da fila",
      confirmar: async (credenciais) => { await window.loja.tirarDoCaixa(linha.uid, credenciais); return true; },
    });
    if (!foi) return;
    aviso("Tirado da fila.");
    await atualizarCaixa();
  } catch (erro) { aviso(erroDoPrograma(erro), true); }
}

// ---------- venda direta: quem passa no caixa sem vendedor ----------

async function comecarVendaDireta() {
  if (!(await garantirCaixaAberto())) return false;
  // um vendedor deixou um orçamento pela metade neste computador
  if (carrinho.length && atendente) {
    if (!(await confirmarAcao({ titulo: `Apagar o orçamento de ${atendente.nome}?`, descricao: "Ficou um orçamento pela metade neste computador. Para começar a venda direta, ele precisa sair.", botao: "Apagar e começar", perigo: true }))) return false;
    limparOrcamento();
  }
  vendaDireta = true;
  desenharOrcamento();
  await mostrarTela("consulta");
  return true;
}

// Dá para sair da venda direta, ver ou receber os pedidos e depois continuar de onde parou.
async function voltarAosPedidos() {
  if (!carrinho.length && !caixaSoRecebe()) { vendaDireta = false; desenharOrcamento(); }
  await mostrarTela("caixa");
}

function desenharDiretaEmAndamento() {
  const caixa = document.getElementById("direta-andamento");
  caixa.hidden = !(vendaDireta && !atendente && carrinho.length);
  if (caixa.hidden) return;
  const subtotal = subtotalDoCarrinho();
  substituir(caixa, el("span", {}, "Em andamento: ", el("strong", {}, `${plural(carrinho.length, "item", "itens")}, ${formatarReais(subtotal - centavosDoDesconto(subtotal))}`)),
    el("button", { type: "button", class: "botao botao-principal", onclick: comAviso(comecarVendaDireta) }, "Continuar"));
}

async function receberNaHora(orcamento) {
  await mostrarTela("caixa");
  await atualizarCaixa();
  const linha = filaCaixa.linhas.find((l) => l.uid === orcamento.uid);
  if (linha) await receberOrcamento(linha);
}

document.getElementById("botao-voltar-caixa").addEventListener("click", comAviso(voltarAosPedidos));
document.getElementById("botao-venda-direta").addEventListener("click", comAviso(comecarVendaDireta));

// No Caixa: pesquisou ou bipou um produto, já começa a venda direta com ele
const buscaDoCaixa = criarBusca(document.getElementById("caixa-bipe"), document.getElementById("sugestoes-caixa"), async (produto) => {
  const lido = document.getElementById("caixa-bipe").value;
  buscaDoCaixa.limpar();
  try { if (await comecarVendaDireta()) escolherProduto(produto, lido); } catch (erro) { aviso(erroDoPrograma(erro), true); }
});
document.getElementById("caixa-busca").addEventListener("input", desenharFila);
document.getElementById("caixa-dias").addEventListener("change", desenharFila);
// saiu da venda direta pelo menu sem pôr nada: o próximo orçamento é de um vendedor
document.querySelectorAll(".nav button").forEach((b) => b.addEventListener("click", () => { if (!carrinho.length && vendaDireta && !caixaSoRecebe()) { vendaDireta = false; desenharOrcamento(); } }));
setInterval(() => atualizarCaixa().catch(() => { /* tenta de novo já já */ }), 8000);
