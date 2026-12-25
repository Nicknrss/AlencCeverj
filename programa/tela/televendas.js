"use strict";

// Vendas > Entrega: pedido por telefone/WhatsApp com entrega.
//
// Formulário: cliente, telefone, endereço, itens (busca ou lista colada), pagamento (Pix, dinheiro
// com troco, cartão), taxa de entrega e observação. "Emitir pedido" salva (com quem atendeu) e imprime
// DUAS vias: a COMANDA DE ENTREGA (vai com o entregador) e a NOTA DO CLIENTE (com Pix, se for Pix).
// Ao lado: os pedidos de hoje, com a situação da entrega (em separação → saiu → entregue / cancelado).
//
// O pedido em andamento fica guardado neste computador (se o programa fechar, ele volta).

const CHAVE_TELEVENDA = "televenda-em-andamento";
const PEDIDO_VAZIO = () => ({
  cliente: "", telefone: "", endereco: "", numero: "", bairro: "", complemento: "", referencia: "",
  pagamento: "pix", trocoPara: "", taxa: "", observacao: "", roboId: null, roboUid: null, atendente: null, corrigindo: null, itens: [],   // itens: [{ codigo, modalidade, quantidade }]
});

let televenda = carregarTelevenda();
let buscaTelevendas = null;

function carregarTelevenda() {
  try {
    return { ...PEDIDO_VAZIO(), ...(JSON.parse(localStorage.getItem(CHAVE_TELEVENDA)) || {}) };
  } catch {
    return PEDIDO_VAZIO();
  }
}

function guardarTelevenda() {
  try { localStorage.setItem(CHAVE_TELEVENDA, JSON.stringify(televenda)); } catch { /* sem armazenamento: tudo bem */ }
  const contador = document.getElementById("contador-televendas");
  contador.hidden = televenda.itens.length === 0;
  contador.textContent = televenda.itens.length;
}

// produto do catálogo (formato da tela) a partir do código
function produtoDaTela(codigo) {
  return catalogo.find((p) => p.codigo === codigo) || null;
}

function totaisDaTelevenda() {
  let subtotal = 0;
  for (const item of televenda.itens) {
    const produto = produtoDaTela(item.codigo);
    const preco = produto && precoDe(produto, item.modalidade);
    if (preco && preco.valor_centavos !== null) subtotal += preco.valor_centavos * item.quantidade;
  }
  let taxa = 0;
  try { taxa = Math.round((lerReais(televenda.taxa) || 0) * 100); } catch { taxa = 0; }
  return { subtotal, taxa, total: subtotal + taxa };
}

// ---------- trocar entre balcão e entrega sem perder a venda ----------

function levarParaEntrega() {
  const cliente = document.getElementById("cliente");
  const observacao = document.getElementById("observacao");
  televenda.itens = carrinho.map(({ codigo, modalidade, quantidade }) => ({ codigo, modalidade, quantidade }));
  televenda.atendente = atendente;
  televenda.cliente = televenda.cliente || cliente.value.trim();
  televenda.observacao = televenda.observacao || observacao.value.trim();
  if (desconto) aviso("O desconto do balcão não vale para entrega e foi retirado.", true);
  cliente.value = "";
  observacao.value = "";
  esvaziarOrcamento();
  guardarTelevenda();
  delete document.getElementById("televenda-formulario").dataset.montado;       // redesenha com o cliente
}

// o endereço fica guardado na entrega, para o caso de voltar
function levarParaBalcao() {
  for (const item of televenda.itens) {
    const produto = produtoDaTela(item.codigo);
    const preco = produto && precoDe(produto, item.modalidade);
    if (preco && preco.valor_centavos !== null) adicionarAoCarrinho(produto, preco, item.quantidade);
  }
  atendente = televenda.atendente;
  document.getElementById("cliente").value = televenda.cliente;
  televenda.itens = [];
  televenda.atendente = null;
  guardarTelevenda();
  salvarCarrinho();
}

// ---------- itens ----------

async function garantirAtendenteTelevenda() {
  if (!televenda.atendente) {
    televenda.atendente = vendedorDaqui() || (await pedirEntrada());
    guardarTelevenda();
    desenharTotaisTelevenda();
  }
  return televenda.atendente;
}

async function adicionarItemTelevenda(produto, modalidade = null, quantidade = 1) {
  if (!(await garantirAtendenteTelevenda())) return;
  const escolhida = modalidade || LeitorLista.escolherModalidade(produto, { embalagem: null, comercio: false }, "EMBALAGEM");
  if (!escolhida) { aviso(`${produto.nome} está sem preço.`, true); return; }
  const existente = televenda.itens.find((i) => i.codigo === produto.codigo && i.modalidade === escolhida);
  if (existente) existente.quantidade = Math.min(existente.quantidade + quantidade, 10000);
  else televenda.itens.push({ codigo: produto.codigo, modalidade: escolhida, quantidade });
  guardarTelevenda();
  desenharItensTelevenda();
  // foca a quantidade do item que acabou de entrar
  const indice = televenda.itens.findIndex((i) => i.codigo === produto.codigo && i.modalidade === escolhida);
  const campo = document.querySelectorAll("#televenda-itens .campo-qtd")[indice];
  if (campo) { campo.focus(); campo.select(); }
}

// itens vindos do "Colar lista"
async function adicionarItensDaLista(itens) {
  if (!(await garantirAtendenteTelevenda())) return false;
  for (const { produto, modalidade, quantidade } of itens) {
    const existente = televenda.itens.find((i) => i.codigo === produto.codigo && i.modalidade === modalidade);
    if (existente) existente.quantidade += quantidade;
    else televenda.itens.push({ codigo: produto.codigo, modalidade, quantidade });
  }
  guardarTelevenda();
  desenharItensTelevenda();
  mostrarTela("televendas");
  return true;
}

function desenharItensTelevenda() {
  const corpo = document.getElementById("televenda-itens");
  if (!corpo) return;
  if (televenda.itens.length === 0) {
    corpo.replaceChildren(el("tr", { class: "tabela-vazia" }, el("td", { colSpan: 5 }, "Busque um produto acima ou cole a lista do cliente.")));
  } else {
    substituir(corpo, televenda.itens.map((item, indice) => {
      const produto = produtoDaTela(item.codigo);
      if (!produto) {
        return el("tr", { class: "situacao-nao-achou" },
          el("td", { colSpan: 4 }, `${item.codigo} — saiu do catálogo`),
          el("td", {}, el("button", { type: "button", class: "botao-icone perigo", onclick: () => tirarItem(indice) }, icone("lixeira"))));
      }
      const preco = precoDe(produto, item.modalidade);
      const modalidades = produto.precos.filter((p) => !p.oculto && p.valor_centavos !== null);
      const selecao = el("select", { class: "campo" },
        modalidades.map((p) => el("option", { value: p.modalidade, selected: p.modalidade === item.modalidade }, `${p.nome} · ${formatarReais(p.valor_centavos)}`)));
      selecao.addEventListener("change", () => { item.modalidade = selecao.value; guardarTelevenda(); desenharItensTelevenda(); });
      const qtd = el("input", { class: "campo campo-qtd", type: "text", inputMode: "numeric", value: item.quantidade });
      qtd.addEventListener("change", () => {
        const n = Number(qtd.value.replace(/\D/g, ""));
        item.quantidade = Math.min(Math.max(1, n || 1), 10000);
        guardarTelevenda();
        desenharItensTelevenda();
      });
      qtd.addEventListener("keydown", (e) => { if (e.key === "Enter") { qtd.blur(); buscaTelevendas.focar(); } });
      return el("tr", {},
        el("td", { class: "nome-produto" }, produto.nome, el("small", {}, produto.codigo)),
        el("td", {}, selecao),
        el("td", {}, qtd),
        el("td", { class: "num" }, el("strong", {}, formatarReais(preco ? preco.valor_centavos * item.quantidade : 0))),
        el("td", {}, el("button", { type: "button", class: "botao-icone perigo", title: "Tirar", onclick: () => tirarItem(indice) }, icone("lixeira"))));
    }));
  }
  desenharTotaisTelevenda();
}

function tirarItem(indice) {
  televenda.itens.splice(indice, 1);
  guardarTelevenda();
  desenharItensTelevenda();
}

function desenharTotaisTelevenda() {
  const caixa = document.getElementById("televenda-totais");
  if (!caixa) return;
  const { subtotal, taxa, total } = totaisDaTelevenda();
  let troco = null;
  if (televenda.pagamento === "dinheiro") {
    try {
      const para = Math.round((lerReais(televenda.trocoPara) || 0) * 100);
      if (para) troco = para - total;
    } catch { troco = null; }
  }
  substituir(caixa,
    el("div", { class: "conta" }, el("span", {}, `Produtos (${plural(televenda.itens.length, "item", "itens")})`), el("span", {}, formatarReais(subtotal))),
    taxa ? el("div", { class: "conta" }, el("span", {}, "Taxa de entrega"), el("span", {}, formatarReais(taxa))) : null,
    el("div", { class: "total" }, el("span", {}, "Total"), el("strong", {}, formatarReais(total))),
    televenda.atendente ? el("div", { class: "atendente" }, el("span", {}, `Atendente: ${televenda.atendente.nome}`),
      el("button", { type: "button", class: "botao-link", onclick: async () => { const a = await trocarVendedor(); if (a) { televenda.atendente = a; guardarTelevenda(); desenharTotaisTelevenda(); } } }, "trocar")) : null,
    troco !== null ? el("div", { class: `conta ${troco < 0 ? "erro-texto" : "desconto"}` },
      el("span", {}, troco < 0 ? "Troco: valor menor que o total!" : "Levar de troco"), el("span", {}, formatarReais(Math.abs(troco)))) : null);
  for (const id of ["botao-emitir", "botao-emitir-galpao"]) document.getElementById(id).disabled = televenda.itens.length === 0;
}

// ---------- formulário ----------

function campoTelevenda(chave, props = {}) {
  const campo = el(props.multilinha ? "textarea" : "input", {
    class: `campo${props.dinheiro ? " campo-dinheiro" : ""}`, type: props.multilinha ? undefined : "text", value: televenda[chave], autocomplete: "off",
    maxLength: props.maximo || 150, placeholder: props.placeholder || "", rows: props.multilinha ? 2 : undefined,
    inputMode: props.dinheiro ? "decimal" : (props.telefone ? "tel" : undefined),
  });
  campo.addEventListener("input", () => {
    televenda[chave] = campo.value;
    guardarTelevenda();
    if (props.dinheiro) desenharTotaisTelevenda();
  });
  return campo;
}

function abrirTelaTelevendas() {
  const raiz = document.getElementById("televenda-formulario");
  if (!raiz.dataset.montado) montarFormularioTelevenda(raiz);
  desenharItensTelevenda();
  desenharProntosDoRobo();
  carregarPedidosDoDia().catch((erro) => aviso(erroDoPrograma(erro), true));
}

function montarFormularioTelevenda(raiz) {
  raiz.dataset.montado = "1";
  const trocoCampo = campoTelevenda("trocoPara", { dinheiro: true, maximo: 12, placeholder: "Ex.: 100,00" });
  const trocoRotulo = rotulo("Troco para (R$)", trocoCampo, { classe: "c2", dica: "Deixe vazio se não precisa de troco." });
  const atualizarTroco = () => { trocoRotulo.hidden = televenda.pagamento !== "dinheiro"; desenharTotaisTelevenda(); };

  const campoBusca = el("input", { class: "campo busca-televenda", type: "text", autocomplete: "off", spellcheck: false, placeholder: "Buscar produto: nome, código ou código de barras", role: "combobox" });
  const sugestoes = el("ul", { id: "sugestoes-televenda", class: "sugestoes", role: "listbox", hidden: true });
  buscaTelevendas = criarBusca(campoBusca, sugestoes, (produto) => { buscaTelevendas.limpar(); adicionarItemTelevenda(produto); });

  const c = televenda.corrigindo;
  substituir(raiz,
    c ? el("p", { class: "mensagem alerta" }, el("strong", {}, `Corrigindo o ${c.codigo}. `), `${textoDaCorrecao(c)} `, el("button", { type: "button", class: "botao-link", onclick: limparTelevenda }, "Desistir da correção")) : null,
    el("section", { class: "cartao" },
      el("div", { class: "cartao-titulo" }, icone("etiqueta"), "Cliente e entrega"),
      el("div", { class: "cartao-corpo" },
        el("div", { class: "grade" },
          rotulo("Nome do cliente", campoTelevenda("cliente", { maximo: 100 }), { classe: "c4", obrigatorio: true }),
          rotulo("Telefone", campoTelevenda("telefone", { maximo: 30, telefone: true, placeholder: "(61) 9 0000-0000" }), { classe: "c2" }),
          rotulo("Endereço", campoTelevenda("endereco", { placeholder: "Rua / quadra / conjunto" }), { classe: "c4", obrigatorio: true }),
          rotulo("Número", campoTelevenda("numero", { maximo: 20 }), { classe: "c2" }),
          rotulo("Bairro", campoTelevenda("bairro", { maximo: 60 }), { classe: "c2" }),
          rotulo("Complemento", campoTelevenda("complemento", { maximo: 100, placeholder: "Casa, apto, bloco…" }), { classe: "c4" }),
          rotulo("Ponto de referência", campoTelevenda("referencia"), { classe: "c6" })))),
    el("section", { class: "cartao" },
      el("div", { class: "cartao-titulo" }, icone("documento"), "Itens do pedido",
        el("div", { class: "acoes" },
          el("button", { type: "button", class: "botao botao-secundario", onclick: () => abrirLista(adicionarItensDaLista) }, "Colar lista"))),
      el("div", { class: "cartao-corpo" },
        el("div", { class: "busca" }, campoBusca, sugestoes),
        el("div", { class: "tabela-rolagem" },
          el("table", { class: "tabela tabela-lista" },
            el("thead", {}, el("tr", {}, el("th", {}, "Produto"), el("th", {}, "Modalidade"), el("th", {}, "Qtd"), el("th", { class: "num" }, "Subtotal"), el("th", {}))),
            el("tbody", { id: "televenda-itens" }))))),
    el("section", { class: "cartao" },
      el("div", { class: "cartao-titulo" }, icone("etiqueta"), "Pagamento"),
      el("div", { class: "cartao-corpo" },
        el("div", { class: "grade" },
          el("div", { class: "rotulo c4" }, el("span", {}, "Forma de pagamento"),
            segmentado([{ valor: "pix", texto: "Pix" }, { valor: "dinheiro", texto: "Dinheiro" }, { valor: "cartao", texto: "Cartão" }],
              televenda.pagamento, (v) => { televenda.pagamento = v; guardarTelevenda(); atualizarTroco(); })),
          rotulo("Taxa de entrega (R$)", campoTelevenda("taxa", { dinheiro: true, maximo: 10, placeholder: "0,00" }), { classe: "c2" }),
          trocoRotulo,
          rotulo("Observação", campoTelevenda("observacao", { multilinha: true, maximo: 500, placeholder: "Ex.: bem gelada, entregar depois das 18h" }), { classe: "c4" })),
        el("div", { id: "televenda-totais", class: "contas televenda-totais" }),
        el("div", { class: "enviar-para" },
          el("button", { id: "botao-emitir", type: "button", class: "botao botao-principal botao-largo botao-grande", onclick: () => emitirPedido(false) }, c ? "Mandar corrigido para o caixa" : "Enviar para o caixa"),
          el("button", { id: "botao-emitir-galpao", type: "button", class: "botao botao-secundario botao-largo", onclick: () => emitirPedido(true) }, c ? "Mandar corrigido para o galpão" : "Enviar para o galpão primeiro")))),
  );
  atualizarTroco();
}

function limparTelevenda() {
  televenda = PEDIDO_VAZIO();
  guardarTelevenda();
  const raiz = document.getElementById("televenda-formulario");
  delete raiz.dataset.montado;
  abrirTelaTelevendas();
}

async function pedirParaLimparTelevenda() {
  if (televenda.itens.length || televenda.cliente) {
    const ok = await confirmarAcao({ titulo: "Limpar o pedido?", descricao: "Os dados do cliente e os itens deste pedido serão apagados.", botao: "Limpar", perigo: true });
    if (!ok) return;
  }
  limparTelevenda();
}

// ---------- pedidos do robô do WhatsApp ----------
// Já confirmados pelo cliente e aprovados no painel do robô. "Puxar" preenche o formulário para conferir e emitir.

// O botão mostra quantos esperam; confere sozinho, sem incomodar se o chatbot estiver desligado.
let pedidosEsperando = 0;
let prontosDoRobo = [];

// Já montados pelo robô, em cima do formulário: um toque preenche tudo para conferir e enviar.
function desenharProntosDoRobo() {
  const outros = prontosDoRobo.filter((p) => p.id !== televenda.roboId);
  substituir(document.getElementById("robo-prontos"), outros.map((p) => el("article", { class: "cartao caixa-item" },
    el("div", { class: "caixa-dados" },
      el("div", { class: "caixa-nome" }, el("span", { class: "etiqueta ok" }, "WhatsApp"), el("strong", { class: "caixa-cliente" }, p.cliente || "Sem nome"),
        p.entrega.pagamento ? el("span", { class: "etiqueta" }, NOME_FORMA[p.entrega.pagamento]) : el("span", { class: "etiqueta alerta" }, "Perguntar o pagamento")),
      el("p", {}, p.itens.map((i) => `${i.quantidade}× ${i.nome}`).join(", ")),
      el("p", { class: "fraco pequeno" }, p.entrega.tipo === "entrega" ? p.entrega.endereco : "Retirada na loja")),
    el("div", { class: "caixa-acoes" }, el("strong", { class: "caixa-valor" }, formatarReais(p.subtotal_centavos + (p.taxa_centavos || 0))),
      el("button", { type: "button", class: "botao botao-principal", onclick: comAviso(() => puxarDoRobo(p, { fechar() {} })) }, "Conferir e enviar")))));
}
async function contarPedidosDoRobo() {
  if (!pessoa || !abre("televendas")) return;
  try { prontosDoRobo = await window.loja.pedidosDoRobo(); } catch { prontosDoRobo = []; /* sem chatbot, ou desligado agora */ }
  const n = prontosDoRobo.length;
  desenharProntosDoRobo();
  document.getElementById("botao-pedidos-robo").textContent = n ? `Pedidos do WhatsApp (${n})` : "Pedidos do WhatsApp";
  if (n > pedidosEsperando && telaAtual !== "inicio" && abre("televendas")) aviso(n === 1 ? "Pedido do WhatsApp pronto em Vendas > Entrega." : `${n} pedidos do WhatsApp prontos em Vendas > Entrega.`);
  pedidosEsperando = n;
}
setInterval(contarPedidosDoRobo, 15000);
setTimeout(contarPedidosDoRobo, 4000);

async function abrirPedidosDoRobo() {
  const pedidos = await window.loja.pedidosDoRobo();
  const modal = abrirModal({
    titulo: "Pedidos do WhatsApp",
    descricao: pedidos.length ? "Confirmados pelo cliente e aprovados. Escolha um para preencher a entrega." : "Nenhum pedido aprovado esperando.",
    corpo: el("div", { class: "lista-pedidos" }, pedidos.map((p) => el("article", { class: "pedido" },
      el("div", { class: "pedido-topo" }, el("strong", {}, `WhatsApp nº ${p.id} · ${p.cliente}`), el("strong", {}, formatarReais(p.subtotal_centavos + (p.taxa_centavos || 0)))),
      el("div", { class: "fraco pequeno" }, p.entrega.tipo === "entrega" ? p.entrega.endereco : "Retirada na loja"),
      el("div", { class: "fraco pequeno" }, p.itens.map((i) => `${i.quantidade}× ${i.nome}`).join(", ")),
      el("div", { class: "pedido-acoes" }, el("button", { type: "button", class: "botao-link", onclick: () => puxarDoRobo(p, modal) }, "Usar este pedido"))))),
    acoes: [{ texto: "Fechar" }],
  });
}

async function puxarDoRobo(p, modal) {
  if (televenda.itens.length || televenda.cliente) {
    const ok = await confirmarAcao({ titulo: "Trocar o pedido em andamento?", descricao: "O pedido que está no formulário será apagado.", botao: "Trocar", perigo: true });
    if (!ok) return;
  }
  const emReais = (centavos) => (centavos ? reaisParaCampo(centavos / 100) : "");
  const e = p.entrega;
  // o chatbot já separa rua, número, bairro, complemento e referência; o que ele não reconhece fica no endereço
  const partes = e.tipo === "entrega" ? e.partes || { endereco: e.endereco } : { endereco: "Retirada na loja" };
  const cortou = String(partes.endereco || "").length > 150;
  limparTelevenda();
  televenda = {
    ...PEDIDO_VAZIO(), roboId: p.id, roboUid: `whatsapp-${p.id}-${p.criado_em}`, cliente: p.cliente, telefone: p.telefone.replace(/^55(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3"),
    endereco: String(partes.endereco || "").slice(0, 150), numero: partes.numero || "", bairro: partes.bairro || "",
    complemento: partes.complemento || "", referencia: partes.referencia || "", pagamento: e.pagamento || "",
    trocoPara: emReais(e.troco_para_centavos), taxa: emReais(p.taxa_centavos),
    observacao: [`Pedido do WhatsApp nº ${p.id}`, cortou ? `Endereço completo: ${e.endereco}` : ""].filter(Boolean).join(". "),
    itens: p.itens.map(({ codigo, modalidade, quantidade }) => ({ codigo, modalidade, quantidade })),
  };
  guardarTelevenda();
  delete document.getElementById("televenda-formulario").dataset.montado;
  abrirTelaTelevendas();
  modal.fechar();
  // o cliente aprovou um valor; se o preço mudou de lá para cá, quem atende precisa saber
  if (totaisDaTelevenda().subtotal !== p.subtotal_centavos) aviso(`Atenção: o cliente aprovou ${formatarReais(p.subtotal_centavos)} em produtos e o preço mudou.`, true);
  else if (!televenda.pagamento) aviso("O cliente não disse como vai pagar. Pergunte antes de enviar.", true);
  else aviso("Pedido preenchido. Confira e envie.");
  desenharProntosDoRobo();
}

// ---------- emitir ----------

// Enviar não imprime sozinho: a comanda é do entregador, e às vezes ele está em outro lugar.
async function perguntarComanda(ref, texto) {
  if (NO_TELEFONE) { aviso(texto); return; }
  if (!(await confirmarAcao({ titulo: "Imprimir a comanda e a nota?", descricao: `${texto} Dá para imprimir depois, em Pedidos de hoje.`, botao: "Sim, imprimir", voltar: "Não" }))) { aviso(texto); return; }
  try { await window.loja.imprimir(ref); aviso(`${texto} Comanda e nota impressas.`); } catch (erro) { aviso(`${texto} Mas não imprimiu: ${erroDoPrograma(erro)}`, true); }
}

// paraGalpao: a mesma escolha do balcão
async function emitirPedido(paraGalpao) {
  const botoes = [document.getElementById("botao-emitir"), document.getElementById("botao-emitir-galpao")];
  botoes.forEach((b) => { b.disabled = true; });
  try {
    if (!televenda.cliente.trim()) throw new Error("Digite o nome do cliente.");
    if (!televenda.endereco.trim()) throw new Error("Digite o endereço de entrega.");
    if (televenda.itens.length === 0) throw new Error("O pedido está sem itens.");
    if (!(await garantirAtendenteTelevenda())) return;
    const dados = {
      tipo: "televenda",
      galpao: paraGalpao,
      atendente: televenda.atendente.codigo,
      roboUid: televenda.roboUid,          // no caixa, é o mesmo pedido que já está na fila
      itens: televenda.itens,
      observacao: televenda.observacao,
      entrega: {
        cliente: televenda.cliente, telefone: televenda.telefone, endereco: televenda.endereco, numero: televenda.numero,
        bairro: televenda.bairro, complemento: televenda.complemento, referencia: televenda.referencia,
        pagamento: televenda.pagamento, trocoPara: lerReais(televenda.trocoPara), taxa: lerReais(televenda.taxa),
      },
    };
    if (televenda.corrigindo) {
      const pronto = await window.loja.corrigirOrcamento(televenda.corrigindo.uid, { ...dados, versao: televenda.corrigindo.versao });
      limparTelevenda();
      await perguntarComanda(pronto.orcamento.uid, avisoDeCorrigido(pronto));
      return;
    }
    const pedido = await window.loja.criarOrcamento(dados);
    const { roboId } = televenda;
    limparTelevenda();
    // veio do WhatsApp: tira da lista do robô (o pedido já está salvo aqui, então um erro só avisa)
    if (roboId) await window.loja.roboRecebido(roboId).then(contarPedidosDoRobo).catch((erro) => aviso(`Pedido salvo, mas ele ainda aparece na lista do WhatsApp: ${erroDoPrograma(erro)}`, true));
    carregarPedidosDoDia();
    await perguntarComanda(pedido.id, `Pedido ${pedido.codigo} foi para o ${paraGalpao ? "galpão separar" : "caixa"}.`);
  } catch (erro) {
    aviso(erroDoPrograma(erro), true);
  } finally {
    botoes.forEach((b) => { b.disabled = televenda.itens.length === 0; });
  }
}

// ---------- pedidos de hoje ----------

const SITUACOES_TELEVENDA = {
  aberto: ["alerta", "Em separação"], saiu: ["destaque", "Saiu para entrega"], entregue: ["ok", "Entregue"], cancelado: ["perigo", "Cancelado"],
};

async function carregarPedidosDoDia() {
  const caixa = document.getElementById("lista-pedidos");
  const hoje = new Date().toDateString();
  const filtro = document.getElementById("filtro-pedidos").value;
  const pedidos = (await window.loja.listarOrcamentos())
    .filter((o) => o.tipo === "televenda" && new Date(o.criado_em).toDateString() === hoje)
    .filter((o) => filtro === "todos" || o.situacao === "aberto" || o.situacao === "saiu");
  if (pedidos.length === 0) {
    caixa.replaceChildren(el("p", { class: "fraco vazio-pedidos" }, filtro === "todos" ? "Nenhum pedido hoje." : "Nenhum pedido em aberto."));
    return;
  }
  substituir(caixa, pedidos.map((p) => {
    const [cor, texto] = SITUACOES_TELEVENDA[p.situacao] || ["", p.situacao];
    const mudar = (situacao, rotuloBotao) => el("button", {
      type: "button", class: "botao-link",
      onclick: async () => {
        try {
          if (situacao === "cancelado") {
            const foi = await pedirCredenciais({
              titulo: `Cancelar o pedido nº ${p.id}?`, descricao: "Precisa do código e da senha do gerente ou do dono. Ele também sai da fila do caixa.", botao: "Cancelar pedido",
              confirmar: async (credenciais) => { await window.loja.mudarSituacao(p.id, situacao, credenciais); return true; },
            });
            if (!foi) return;
          } else await window.loja.mudarSituacao(p.id, situacao);
          carregarPedidosDoDia();
        } catch (erro) { aviso(erroDoPrograma(erro), true); }
      },
    }, rotuloBotao);
    return el("article", { class: `pedido situacao-${p.situacao}` },
      el("div", { class: "pedido-topo" },
        el("strong", {}, `${p.codigo || `#${p.id}`} · ${formatarHora(p.criado_em)}`),
        el("span", { class: `etiqueta ${cor}` }, texto)),
      el("div", { class: "pedido-cliente" }, p.cliente),
      el("div", { class: "fraco pequeno" }, [p.entrega.endereco, p.entrega.numero].filter(Boolean).join(", ") + (p.entrega.bairro ? ` — ${p.entrega.bairro}` : "")),
      el("div", { class: "pedido-linha" },
        el("span", {}, `${plural(p.itens.length, "item", "itens")} · ${{ pix: "Pix", dinheiro: "Dinheiro", cartao: "Cartão" }[p.entrega.pagamento] || "Perguntar o pagamento"}`),
        el("strong", {}, formatarReais(p.total_centavos))),
      el("div", { class: "pedido-acoes" },
        p.situacao === "aberto" ? mudar("saiu", "Saiu para entrega") : null,
        p.situacao === "saiu" ? mudar("entregue", "Entregue") : null,
        p.situacao === "aberto" || p.situacao === "saiu" ? mudar("cancelado", "Cancelar") : null,
        botaoImprimir(p.id, "botao-link", "Reimprimir"),
        botaoPdf(p.id, "botao-link", "PDF")));
  }));
}
