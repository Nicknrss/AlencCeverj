"use strict";

// Painel de atendimento. Funciona igual no celular e no computador; tudo passa pelo servidor do robô.

const app = document.getElementById("app");
let eu = null;
let tela = ["pedidos", "clientes", "ajustes"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "conversas";
let aberta = null;         // id da conversa aberta
let lado = "papo";         // no celular: "papo" ou "pedido"
let conversas = null;       // null = ainda carregando
let pedidos = [];
let conversa = null;
let situacao = null;
let filtro = "todas";       // "todas", "chamam" ou "comigo"
let procura = "";          // o que está escrito na busca de conversas
let secao = null;          // parte dos Ajustes que está aberta
let rascunhos = new Map(); // texto que a pessoa estava digitando em cada conversa
let eventos = null;

// ---------- ferramentas ----------

function el(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k.includes("-") || k === "for" || k === "role") e.setAttribute(k, v);
    else e[k] = v;
  }
  e.append(...filhos.flat(3).filter((f) => f !== null && f !== undefined && f !== false));
  return e;
}

function icone(nome, classe = "") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  svg.setAttribute("class", `icone ${classe}`);
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", `/icones/icones.svg#${nome}`);
  svg.append(use);
  return svg;
}

const reais = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const hora = (t) => {
  const d = new Date(t);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
};
// *negrito* do WhatsApp
const formatar = (t) => t.split(/(\*[^*\n]+\*)/).map((p) => (/^\*[^*\n]+\*$/.test(p) ? el("strong", {}, p.slice(1, -1)) : p));
const nomeDe = (c) => c.nome || telefone(c.telefone) || "Cliente";
const diaDe = (t) => {
  const dia = new Date(t).toDateString();
  if (dia === new Date().toDateString()) return "Hoje";
  if (dia === new Date(Date.now() - 86400000).toDateString()) return "Ontem";
  return new Date(t).toLocaleDateString("pt-BR", { day: "numeric", month: "long" });
};
const haQuanto = (t) => {
  const min = Math.floor((Date.now() - t) / 60000);
  return min < 1 ? "agora" : min < 60 ? `${min} min` : hora(t);
};
const simples = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const telefone = (t) => String(t || "").replace(/^55(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");

let tempoAviso;
function aviso(texto, erro = false) {
  const a = document.getElementById("aviso");
  a.textContent = texto;
  a.className = erro ? "aviso erro" : "aviso";
  a.hidden = false;
  clearTimeout(tempoAviso);
  tempoAviso = setTimeout(() => { a.hidden = true; }, erro ? 6000 : 2500);
}

async function pedir(caminho, corpo) {
  let r;
  try {
    r = await fetch(caminho, corpo === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  } catch {
    throw new Error("Sem conexão com o robô. Confira a internet ou se o programa está aberto.");
  }
  const dados = await r.json().catch(() => ({}));
  if (r.status === 401 && eu) { eu = null; iniciar(); }
  if (!r.ok) throw new Error(dados.erro || "Algo deu errado.");
  return dados;
}

// botão que espera terminar e mostra o erro, se houver
function botao(texto, acao, classe = "") {
  const b = el("button", { type: "button", class: `botao ${classe}` }, texto);
  b.addEventListener("click", () => tentar(acao, b));
  return b;
}
const botaoIcone = (nome, titulo, acao, classe = "") => { const b = botao(icone(nome), acao, `so-icone ${classe}`); b.setAttribute("aria-label", titulo); b.title = titulo; return b; };

// Pergunta por cima da tela. Devolve o que foi digitado (ou true); null se desistiu.
function perguntar({ titulo, texto, rotulo, confirmar, perigo = false }) {
  return new Promise((resolver) => {
    const campo = rotulo ? el("input", { class: "campo", maxLength: 300, autocomplete: "off" }) : null;
    let resposta = null;
    const janela = el("dialog", { "aria-label": titulo }, el("form", { onsubmit: (e) => { e.preventDefault(); resposta = campo ? campo.value : true; janela.close(); } },
      el("h2", {}, titulo), texto ? el("p", {}, texto) : null, campo ? el("label", { class: "rotulo" }, rotulo, campo) : null,
      el("div", { class: "linha" }, el("button", { type: "button", class: "botao", onclick: () => janela.close() }, "Voltar"), el("button", { class: `botao ${perigo ? "perigo" : "principal"}` }, confirmar))));
    janela.addEventListener("close", () => { janela.remove(); resolver(resposta); });
    document.body.append(janela);
    janela.showModal();
  });
}

async function copiar(texto) {
  // fora do HTTPS o navegador não libera a área de transferência: seleciona do jeito antigo
  if (navigator.clipboard) await navigator.clipboard.writeText(texto);
  else { const t = el("textarea", { value: texto }); document.body.append(t); t.select(); document.execCommand("copy"); t.remove(); }
  aviso("Copiado.");
}
async function tentar(acao, b) {
  if (b) b.disabled = true;
  try { await acao(); } catch (e) { aviso(e.message, true); } finally { if (b) b.disabled = false; }
}
// um toque liga para o cliente; sem telefone conhecido, não aparece
function ligar(numero, nome, classe = "vazado") {
  if (!/^\d{10,15}$/.test(numero || "")) return null;
  return el("a", { class: `botao so-icone ${classe}`, href: `tel:+${numero}`, "aria-label": `Ligar para ${nome}`, title: `Ligar para ${nome}` }, icone("phone"));
}
const rota = (id, acao = "") => `/api/conversas/${encodeURIComponent(id)}${acao ? `/${acao}` : ""}`;

// ---------- entrada ----------

async function iniciar() {
  if (eventos) { eventos.close(); eventos = null; }
  try { eu = await pedir("/api/eu"); } catch (e) {
    if (e.message.startsWith("Sem conexão")) { app.replaceChildren(el("div", { class: "vazio" }, icone("triangle-alert"), el("h2", {}, "Sem conexão com o robô"), el("p", {}, "Confira se o programa está aberto no computador da loja e se você está no mesmo Wi-Fi."), botao("Tentar de novo", iniciar, "principal"))); return; }
    return desenharEntrada();
  }
  document.title = `Pedidos · ${eu.loja}`;
  desenharPainel();
  await atualizar();
  eventos = new EventSource("/api/eventos");
  eventos.onmessage = ({ data }) => { const { id } = JSON.parse(data); agendarAtualizacao(id); };
  eventos.onopen = () => { semConexao = false; agendarAtualizacao(aberta); };     // voltou a conexão: busca o que perdeu
  eventos.onerror = () => { semConexao = true; desenharFaixa(); };
}

async function desenharEntrada() {
  const { loja, primeiroAcesso } = await pedir("/api/inicio");
  // o aplicativo do computador abre a página já com o código do primeiro acesso
  const doAplicativo = (location.hash.match(/^#codigo=(\d{6})$/) || [])[1];
  if (doAplicativo) history.replaceState(null, "", "/");
  const codigo = el("input", { class: "campo", inputMode: "numeric", autocomplete: "one-time-code", required: true, value: doAplicativo || "" });
  const nome = el("input", { class: "campo", autocomplete: "username", required: true });
  const senha = el("input", { class: "campo", type: "password", autocomplete: primeiroAcesso ? "new-password" : "current-password", required: true, minLength: primeiroAcesso ? 8 : 0 });
  const enviar = el("button", { class: "botao principal inteiro" }, primeiroAcesso ? "Criar acesso do dono" : "Entrar");
  const erro = el("p", { class: "erro-campo", role: "alert", hidden: true });
  app.replaceChildren(el("div", { class: "entrada" }, el("form", {
    onsubmit: async (ev) => {
      ev.preventDefault();
      enviar.disabled = true;
      erro.hidden = true;
      try {
        await pedir(primeiroAcesso ? "/api/primeiro-acesso" : "/api/entrar", { codigo: codigo.value, nome: nome.value, senha: senha.value });
        await iniciar();
      } catch (e) { erro.textContent = e.message; erro.hidden = false; } finally { enviar.disabled = false; }
    },
  },
  el("img", { src: "/icones/icone-192.png", alt: "" }),
  el("div", { class: "cabeca" }, el("h1", {}, loja), el("p", { class: "fraco" }, primeiroAcesso ? "Primeiro acesso: crie o nome e a senha do dono." : "Entre para ver as conversas e os pedidos.")),
  primeiroAcesso && !doAplicativo ? el("label", { class: "rotulo" }, "Código", codigo, el("span", { class: "fraco" }, "Aparece na janela do robô, no computador da loja.")) : null,
  el("label", { class: "rotulo" }, "Nome", nome),
  el("label", { class: "rotulo" }, "Senha", senha, primeiroAcesso ? el("span", { class: "fraco" }, "Pelo menos 8 caracteres.") : null),
  erro, enviar)));
}

// ---------- estrutura ----------

let semConexao = false;

function desenharPainel() {
  const item = (nome, texto, figura) => el("button", { type: "button", id: `menu-${nome}`, onclick: () => { if (nome === "ajustes" && tela === nome) secao = null; irPara(nome); } },
    el("span", { class: "marca" }, icone(figura)), texto, el("span", { class: "contador", id: `conta-${nome}`, hidden: true }));
  app.replaceChildren(el("div", { class: "painel", id: "painel" },
    el("div", { id: "faixa", class: "sem-caixa" }),
    el("main", { class: "tela", id: "tela" }),
    el("nav", { class: "menu", "aria-label": "Seções" }, item("conversas", "Conversas", "message-circle"), item("pedidos", "Pedidos", "clipboard-list"), item("clientes", "Clientes", "contact-round"), eu.papel === "dono" ? item("relatorio", "Vendas", "trophy") : null, item("ajustes", "Ajustes", "settings"))));
  irPara(tela);
}

// aviso fixo no alto quando nada vai funcionar até alguém agir
function desenharFaixa() {
  const caixa = document.getElementById("faixa");
  if (!caixa) return;
  const desligado = situacao && !situacao.whatsapp.conectado;
  if (semConexao) caixa.replaceChildren(el("div", { class: "faixa", role: "status" }, icone("triangle-alert", "p"), "Sem conexão com o robô. Tentando de novo…"));
  else if (desligado && !(tela === "ajustes" && secao === "whatsapp") && !(tela === "conversas" && aberta)) {
    caixa.replaceChildren(eu.papel === "dono"
      ? el("button", { type: "button", class: "faixa", onclick: () => abrirSecao("whatsapp") }, icone("triangle-alert", "p"), "WhatsApp desconectado. Conectar", icone("chevron-right", "p"))
      : el("div", { class: "faixa" }, icone("triangle-alert", "p"), "WhatsApp desconectado. Avise o dono."));
  } else caixa.replaceChildren();
}

// O botão Voltar do telefone fecha a conversa (ou a parte dos Ajustes) em vez de sair do painel.
const dentro = () => Boolean(history.state && history.state.dentro);
const voltar = () => { if (dentro()) history.back(); else fecharUmPasso(); };
function fecharUmPasso() {
  if (tela === "conversas" && aberta) fecharConversa();
  else if (tela === "ajustes" && secao) { secao = null; irPara("ajustes"); }
}
// fecha tudo de uma vez, mesmo com o pedido aberto por cima
function sairDaConversa() {
  const passos = dentro() ? (history.state.pedido ? 2 : 1) : 0;
  fecharConversa();
  if (passos) history.go(-passos);
}
function mostrarLado(nome) {
  if (nome === "papo" && history.state && history.state.pedido) { history.back(); return; }
  if (nome === "pedido" && dentro() && !history.state.pedido) history.pushState({ dentro: true, pedido: true }, "");
  lado = nome;
  if (conversa) desenharConversa();
}
window.addEventListener("popstate", () => {
  if (!eu) return;
  if (!dentro()) { fecharUmPasso(); return; }
  if (tela === "conversas" && conversa) { lado = history.state.pedido ? "pedido" : "papo"; desenharConversa(); }
});

function marcarLendo() {
  const lendo = (tela === "conversas" && Boolean(aberta)) || (tela === "ajustes" && Boolean(secao));
  if (lendo && !dentro()) history.pushState({ dentro: true }, "");
  document.getElementById("painel").classList.toggle("lendo", lendo);
  desenharFaixa();
}

function irPara(nome) {
  tela = nome;
  document.getElementById("aviso").hidden = true;
  for (const n of ["conversas", "pedidos", "clientes", "relatorio", "ajustes"]) {
    const b = document.getElementById(`menu-${n}`);
    if (!b) continue;
    if (n === nome) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  }
  if (nome === "conversas") desenharConversas();
  if (nome === "pedidos") desenharPedidos();
  if (nome === "clientes") { document.getElementById("tela").replaceChildren(); tentar(desenharClientes); }
  if (nome === "relatorio") { document.getElementById("tela").replaceChildren(); tentar(desenharRelatorio); }
  if (nome === "ajustes") desenharAjustes();
  marcarLendo();
}

let esperando = null;
let mudou = new Set();
function agendarAtualizacao(id) {
  mudou.add(id);
  clearTimeout(esperando);
  esperando = setTimeout(() => tentar(atualizar), 150);
}

let chamando = new Set();
async function atualizar() {
  const mudancas = mudou;
  mudou = new Set();
  [conversas, pedidos, situacao] = await Promise.all([pedir("/api/conversas"), pedir("/api/pedidos"), pedir("/api/situacao")]);
  const chamadas = conversas.filter((c) => c.atencao);
  const novas = chamadas.filter((c) => !chamando.has(c.id + c.atencao));
  chamando = new Set(chamadas.map((c) => c.id + c.atencao));
  if (novas.length && mudancas.size) tocar();
  const aprovar = pedidos.filter((p) => p.situacao === "aguardando").length;
  contar("conversas", chamadas.length);
  contar("pedidos", aprovar);
  const total = chamadas.length + aprovar;
  document.title = `${total ? `(${total}) ` : ""}Pedidos · ${eu.loja}`;
  if (navigator.setAppBadge) navigator.setAppBadge(total).catch(() => {});      // número no ícone do atalho (só com HTTPS)
  if (tela === "conversas") {
    if (aberta && (mudancas.has(aberta) || !conversa)) await carregarConversa();
    desenharLista();
  }
  if (tela === "pedidos" && !document.getElementById("tela").contains(document.activeElement)) desenharPedidos();
  if (tela === "ajustes" && aoMudarSituacao) aoMudarSituacao();
  desenharFaixa();
}

function contar(nome, n) {
  const c = document.getElementById(`conta-${nome}`);
  if (!c) return;
  c.textContent = n;
  c.hidden = !n;
}

// som curto quando alguém precisa de atendimento (só depois do primeiro toque na tela: regra do navegador)
let som = null;
document.addEventListener("pointerdown", () => { som = som || new AudioContext(); som.resume(); });
function tocar() {
  if (navigator.vibrate) navigator.vibrate(200);
  if (!som || som.state !== "running") return;
  const o = som.createOscillator();
  const g = som.createGain();
  o.frequency.value = 880;
  g.gain.setValueAtTime(0.15, som.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, som.currentTime + 0.4);
  o.connect(g).connect(som.destination);
  o.start();
  o.stop(som.currentTime + 0.4);
}

// ---------- conversas ----------

// O teste é uma conversa de mentira em que a pessoa escreve no lugar do cliente.
const TESTE_VAZIO = { id: "teste", canal: "teste", nome: "Teste do robô", telefone: "", modo: "robo", etapa: "livre", itens: [], naoAchei: [], mensagens: [], total: 0, pedido: null };
function abrirTeste() { aberta = "teste"; conversa = null; lado = "papo"; irPara("conversas"); }

function desenharConversas() {
  quadro = null;
  document.getElementById("tela").replaceChildren(el("div", { class: "divisao", id: "conversas" },
    el("div", { class: "lista", id: "lista" }), el("section", { class: "detalhe", id: "conversa", "aria-label": "Conversa" })));
  desenharLista();
  if (aberta) tentar(carregarConversa); else fecharConversa();
}

// verde = normal, amarela = só responde por áudio, vermelha = o robô e o cliente não se entendem
const PRIORIDADES = { verde: ["ok", "Normal"], amarela: ["alerta", "Prioridade média"], vermelha: ["perigo", "Prioridade alta"] };
function esperaDesde(em) {
  const min = Math.max(0, Math.floor((Date.now() - em) / 60000));
  if (min < 1) return "esperando agora";
  return `espera há ${min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}` : contagem(Math.floor(min / 1440), "dia", "dias")}`;
}
function seloDaEspera(c) {
  const [cor, nome] = PRIORIDADES[c.prioridade] || PRIORIDADES.verde;
  return el("span", { class: `etiqueta ${cor}` }, icone(c.prioridade === "vermelha" ? "triangle-alert" : c.prioridade === "amarela" ? "mic" : "hand", "p"), `${nome}, ${esperaDesde(c.atencao_em || c.atualizado_em)}`);
}
setInterval(() => { if (tela === "conversas" && conversas && conversas.some((c) => c.atencao)) { desenharLista(); if (conversa && conversa.atencao && quadro) desenharConversa(); } }, 60000);

// A busca e os filtros são montados uma vez; mensagem nova troca só as conversas, sem tirar quem está digitando.
function montarLista(lista) {
  const busca = el("input", { class: "campo", type: "search", placeholder: "Nome ou telefone", "aria-label": "Procurar conversa", autocomplete: "off", value: procura });
  busca.addEventListener("input", () => { procura = busca.value; desenharLista(); });
  lista.replaceChildren(
    el("header", { class: "topo" }, el("h1", { class: "cresce" }, eu.loja), eu.papel === "dono" ? botaoIcone("flask-conical", "Testar o robô", abrirTeste, "vazado") : null),
    el("div", { class: "procurar", id: "procurar" }, el("div", { class: "busca" }, icone("search"), busca), el("div", { class: "filtro", id: "filtro", role: "group", "aria-label": "Mostrar" })),
    el("div", { id: "itens-lista" }));
}

function desenharLista() {
  const lista = document.getElementById("lista");
  if (!lista) return;
  if (!lista.firstChild) montarLista(lista);
  const itens = document.getElementById("itens-lista");
  document.getElementById("procurar").hidden = !conversas || !conversas.length;
  if (!conversas) { itens.replaceChildren(...Array.from({ length: 5 }, () => el("div", { class: "esqueleto" }))); return; }
  if (!conversas.length) {
    itens.replaceChildren(el("div", { class: "vazio" }, icone("message-circle"), el("h2", {}, "Nenhuma conversa ainda"),
      el("p", {}, "Quando um cliente escrever, a conversa aparece aqui."), eu.papel === "dono" ? botao("Testar o robô", abrirTeste, "principal") : null));
    return;
  }
  const grupos = { todas: conversas, chamam: conversas.filter((c) => c.atencao), comigo: conversas.filter((c) => c.modo === "humano" && c.responsavel === eu.nome) };
  const opcao = (nome, texto) => el("button", { type: "button", "aria-pressed": String(filtro === nome), onclick: () => { filtro = nome; desenharLista(); } }, texto, nome !== "todas" && grupos[nome].length ? el("span", { class: "num" }, String(grupos[nome].length)) : null);
  document.getElementById("filtro").replaceChildren(opcao("todas", "Todas"), opcao("chamam", "Esperando"), opcao("comigo", "Comigo"));
  const texto = simples(procura.trim());
  const numeros = procura.replace(/\D/g, "");
  const visiveis = grupos[filtro].filter((c) => !texto || simples(nomeDe(c)).includes(texto) || (numeros.length > 2 && (c.telefone || "").includes(numeros)));
  const rolagem = lista.scrollTop;
  itens.replaceChildren(...visiveis.map((c) => el("button", { type: "button", class: "lista-item", "aria-current": String(c.id === aberta), onclick: () => abrirConversa(c.id) },
    el("span", { class: "meio" }, el("strong", {}, nomeDe(c)), el("span", { class: "fraco previa" }, (c.ultima || "").replace(/\*/g, "").replace(/\s+/g, " ")),
      c.atencao ? [seloDaEspera(c), el("span", { class: "fraco motivo" }, c.atencao)]
        : c.modo === "robo" ? null : el("span", { class: "etiqueta" }, icone("user-round", "p"), c.modo === "humano" ? `Com ${c.responsavel === eu.nome ? "você" : c.responsavel || "a equipe"}` : "Robô desligado aqui")),
    el("span", { class: "ponta" }, el("span", { class: "fraco num" }, haQuanto(c.atualizado_em)), c.nao_lidas ? el("span", { class: "contador", "aria-label": `${c.nao_lidas} não lidas` }, String(c.nao_lidas)) : null))));
  if (!visiveis.length) itens.append(el("div", { class: "vazio" }, icone(texto ? "search" : "circle-check"), el("p", {}, texto ? "Nenhuma conversa com esse nome ou telefone." : filtro === "chamam" ? "Ninguém esperando agora." : "Você não está atendendo ninguém. Abra uma conversa e toque em Assumir.")));
  lista.scrollTop = rolagem;
}

function abrirConversa(id) {
  aberta = id;
  conversa = null;
  lado = "papo";
  tentar(carregarConversa);
  desenharLista();
}

function fecharConversa() {
  aberta = null;
  conversa = null;
  quadro = null;
  document.getElementById("conversas").classList.remove("aberta");
  document.getElementById("conversa").replaceChildren(el("div", { class: "vazio" }, icone("message-circle"), el("p", {}, "Escolha uma conversa para ver as mensagens e o pedido.")));
  marcarLendo();
  desenharLista();
}

async function carregarConversa() {
  const id = aberta;
  const nova = id === "teste" && !(conversas || []).some((c) => c.id === id) ? structuredClone(TESTE_VAZIO) : await pedir(rota(id));
  if (id !== aberta || tela !== "conversas") return;
  conversa = nova;
  desenharConversa();
  if (conversa.nao_lidas && document.visibilityState === "visible") pedir(rota(id, "lida"), {}).catch(() => {});
}

// ---------- frases prontas ----------
// Um toque coloca a frase no campo; a pessoa confere e envia.
async function escolherFrase(campo) {
  const frases = await pedir("/api/frases");
  const janela = el("dialog", { class: "folha", "aria-label": "Frases prontas" },
    el("div", { class: "linha" }, el("h2", { class: "cresce" }, "Frases prontas"), botaoIcone("x", "Fechar", () => janela.close(), "vazado")),
    frases.length ? el("div", { class: "frases" }, frases.map((f) => el("button", { type: "button", onclick: () => {
      campo.value = campo.value.trim() ? `${campo.value.trimEnd()} ${f.texto}` : f.texto;
      campo.dispatchEvent(new Event("input"));
      janela.close();
      campo.focus();
    } }, f.titulo ? el("strong", {}, f.titulo) : null, el("span", {}, f.texto))))
      : el("p", { class: "fraco" }, "Nenhuma frase ainda."),
    eu.papel === "dono" ? botao("Mudar as frases", () => { janela.close(); abrirSecao("respostas"); }, "vazado") : null);
  janela.addEventListener("close", () => janela.remove());
  janela.addEventListener("click", (e) => { if (e.target === janela) janela.close(); });
  document.body.append(janela);
  janela.showModal();
}

// ---------- uma conversa ----------
// O quadro é montado uma vez por conversa; mensagem nova troca só o miolo, sem fechar o teclado de quem digita.
let quadro = null;

function montarQuadro(c) {
  const teste = c.canal === "teste";
  const campo = el("textarea", { class: "campo", rows: 1, placeholder: teste ? "Escreva como se fosse o cliente" : "Mensagem", value: rascunhos.get(c.id) || "", "aria-label": "Mensagem" });
  campo.addEventListener("input", () => rascunhos.set(c.id, campo.value));
  const enviar = botaoIcone("send-horizontal", "Enviar", async () => {
    const texto = campo.value;
    if (!texto.trim()) return;
    await pedir(teste ? "/api/teste" : rota(c.id, "mensagem"), { texto });
    rascunhos.delete(c.id);
    campo.value = "";
    campo.focus();
  }, "principal");
  campo.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(min-width: 900px)").matches) { e.preventDefault(); enviar.click(); }
  });
  const q = {
    id: c.id, topo: el("header", { class: "topo" }), acao: el("div", { class: "agora" }), abas: el("div", { class: "abas" }), corpo: el("div"),
    urgente: el("p", { class: "nota alerta so-audio", role: "status", hidden: true }, icone("mic"), el("span")),
    mensagens: el("div", { class: "mensagens", role: "log", "aria-label": "Mensagens" }), pedido: el("aside", { class: "pedido-lado", "aria-label": "Pedido" }), novo: true,
  };
  const m = q.mensagens;
  const descer = botao([icone("arrow-down", "p"), "Mais recentes"], () => { m.scrollTop = m.scrollHeight; }, "descer");
  descer.hidden = true;
  m.addEventListener("scroll", () => { descer.hidden = m.scrollHeight - m.scrollTop - m.clientHeight < 200; });
  let audio = teste ? null : botaoIcone("message-square-text", "Frases prontas", () => escolherFrase(campo), "vazado");
  if (teste) {
    const arquivo = el("input", { type: "file", accept: ".ogg,.opus,.wav,.mp3", hidden: true, "aria-label": "Áudio de teste" });
    arquivo.addEventListener("change", () => tentar(async () => {
      if (!arquivo.files[0]) return;
      const url = await new Promise((ok, erro) => { const l = new FileReader(); l.onload = () => ok(l.result); l.onerror = erro; l.readAsDataURL(arquivo.files[0]); });
      arquivo.value = "";
      await pedir("/api/teste", { audio: url.split(",")[1] });
    }));
    audio = [arquivo, botaoIcone("mic", "Mandar um arquivo de áudio", () => arquivo.click())];
  }
  q.corpo.append(el("div", { class: "papo" }, teste ? el("p", { class: "dica-teste" }, "Aqui você é o cliente. Nada sai para o WhatsApp.") : null,
    el("div", { class: "rolo" }, q.mensagens, descer), el("div", { class: "escrever" }, audio, campo, enviar)), q.pedido);
  document.getElementById("conversa").replaceChildren(q.topo, q.abas, q.acao, q.urgente, q.corpo);
  return q;
}

function linhasDeMensagem(c) {
  let dia = null;
  const linhas = [];
  for (const m of c.mensagens) {
    if (diaDe(m.criado_em) !== dia) { dia = diaDe(m.criado_em); linhas.push(el("p", { class: "dia" }, dia)); }
    const audio = m.tipo === "audio";
    linhas.push(el("div", { class: `mensagem${m.autor === "cliente" ? "" : " nossa"}` }, formatar(audio ? m.texto.replace(/^🎤 /, "") : m.texto),
      el("small", {}, audio ? [icone("mic", "p"), "Áudio"] : m.autor === "robo" ? [icone("bot", "p"), "Robô"] : m.autor === "cliente" ? null : [icone("user-round", "p"), m.quem], el("span", { class: "num" }, hora(m.criado_em)))));
  }
  const ultima = c.mensagens.at(-1);
  if (c.canal === "teste" && ultima && ultima.autor === "cliente" && c.modo === "robo" && Date.now() - ultima.criado_em < 90000) linhas.push(el("p", { class: "fraco esperando" }, "O robô espera uns segundos para juntar as mensagens…"));
  if (!linhas.length) linhas.push(el("div", { class: "vazio" }, icone("flask-conical"), el("h2", {}, "Mande uma lista"), el("p", {}, "Por exemplo: 2 fardos coca 2l e 3 heineken 269. O microfone envia um áudio salvo (.ogg, .mp3 ou .wav).")));
  return linhas;
}

function desenharConversa() {
  const c = conversa;
  if (!quadro || quadro.id !== c.id) quadro = montarQuadro(c);
  const q = quadro;
  document.getElementById("conversas").classList.add("aberta");
  marcarLendo();

  const mudarModo = (modo, texto) => async () => { await pedir(rota(c.id, "modo"), { modo }); aviso(texto); };
  const teste = c.canal === "teste";
  const minha = c.modo === "humano" && c.responsavel === eu.nome;
  const estado = teste ? "Conversa de mentira" : c.atencao || (c.modo === "robo" ? "O robô está atendendo" : c.modo === "humano" ? (minha ? "Você está atendendo" : `Com ${c.responsavel || "a equipe"}`) : "Robô desligado aqui");
  const concluir = async () => {
    const r = await perguntarResultado(c, c.motivos);
    if (!r) return;
    await pedir(rota(c.id, "resolver"), r);
    aviso("Conversa concluída.");
    sairDaConversa();
  };
  // os mesmos botões: no computador ficam no alto; no telefone, numa linha só deles, com o nome escrito
  const acoes = () => [
    c.modo === "humano" && !c.responsavel && !teste ? botao([icone("hand", "p"), "Assumir"], mudarModo("humano", "Agora é com você. O robô está pausado aqui."), "principal") : null,
    c.modo !== "robo" ? botaoIcone("bot", "Devolver para o robô", mudarModo("robo", "O robô voltou a atender aqui."))
      : teste ? null : botao([icone("hand", "p"), "Assumir"], mudarModo("humano", "Agora é com você. O robô está pausado aqui."), c.atencao ? "principal" : ""),
    !teste && c.mensagens.length && !c.pedido && (c.modo === "humano" || c.atencao) ? botao([icone("check", "p"), "Concluir"], concluir, c.modo === "humano" && c.responsavel ? "principal" : "") : null,
  ].filter(Boolean);
  q.topo.replaceChildren(...[botaoIcone("arrow-left", "Voltar", voltar, "vazado voltar"),
    el("div", { class: "cresce" }, el("h1", {}, teste ? "Teste do robô" : nomeDe(c)), el("p", { class: "fraco" }, el("span", { class: "no-pc" }, c.atencao && !teste ? [seloDaEspera(c), " "] : null, estado), el("span", { class: "no-cel" }, telefone(c.telefone) || (teste ? estado : "")))),
    ligar(c.telefone, nomeDe(c)), el("div", { class: "linha no-pc" }, acoes())].filter(Boolean));
  q.acao.replaceChildren(el("span", { class: `cresce${c.atencao ? " chama" : ""}` }, c.atencao && !teste ? seloDaEspera(c) : null, c.atencao && !teste ? el("span", { class: "motivo" }, estado) : estado), ...acoes());
  q.acao.hidden = teste && c.modo === "robo";
  q.urgente.hidden = c.prioridade === "verde" && !(c.soAudio && c.modo === "humano");
  q.urgente.lastChild.textContent = c.soAudio ? "Esta pessoa só manda áudio e pode não saber ler. Responda por áudio no WhatsApp da loja, ou ligue." : "O robô não conseguiu entender esta pessoa. Leia a conversa, ou ligue para ela.";

  const aba = (nome, texto) => el("button", { type: "button", "aria-pressed": String(lado === nome), onclick: () => mostrarLado(nome) }, texto);
  q.abas.replaceChildren(aba("papo", "Conversa"), aba("pedido", c.itens.length || c.pedido ? `Pedido · ${reais(c.pedido ? c.pedido.subtotal_centavos : c.total)}` : "Pedido"));
  q.corpo.className = `corpo-conversa vendo-${lado}`;

  // quem subiu para ler mensagens antigas não é puxado para baixo
  const m = q.mensagens;
  const noFim = q.novo || m.scrollHeight - m.scrollTop - m.clientHeight < 80;
  const posicao = m.scrollTop;
  m.replaceChildren(...linhasDeMensagem(c));
  m.scrollTop = noFim ? m.scrollHeight : posicao;
  q.novo = false;

  // quem está mexendo num campo do pedido não perde o que está fazendo
  const mexendo = q.pedido.contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName);
  if (!mexendo) { const rolagem = q.pedido.scrollTop; q.pedido.replaceChildren(...partesDoPedido(c)); q.pedido.scrollTop = rolagem; }
}

const ETAPAS = {
  livre: "Sem pedido em andamento", duvida: "O robô perguntou qual produto é", quantidade: "O robô perguntou a quantidade", embalagem: "O robô perguntou se é fardo ou unidade", mais: "O robô mandou a lista e perguntou se está certa",
  entrega: "O robô perguntou se é entrega ou retirada", telefone: "O robô pediu o telefone", endereco: "O robô pediu o endereço", nome: "O robô pediu o nome", pagamento: "O robô perguntou o pagamento",
  revisao: "Confira e envie o orçamento", confirmar: "Esperando o cliente dizer SIM", aguardando: "Pedido confirmado pelo cliente",
};

function partesDoPedido(c) {
  if (c.pedido) return [el("div", {}, el("h2", {}, ETAPAS.aguardando), el("p", { class: "fraco" }, "Confira e aprove.")), cartaoPedido(c.pedido, false), cadastroNaConversa(c)];

  const itens = c.itens.map(({ codigo, nome, modalidade, quantidade, modalidades }) => ({ codigo, nome, modalidade, quantidade, modalidades }));
  const precoDe = (i) => (i.modalidades.find((m) => m.modalidade === i.modalidade) || { valor_centavos: 0 }).valor_centavos;
  const lista = el("div");
  const total = el("div", { class: "total" });
  let gravando = Promise.resolve();
  const salvar = () => {
    // foto do pedido agora: um clique rápido depois do outro grava na ordem certa
    const foto = itens.map(({ codigo, modalidade, quantidade }) => ({ codigo, modalidade, quantidade }));
    desenhar();
    gravando = gravando.catch(() => {}).then(() => pedir(rota(c.id, "itens"), { itens: foto }));
    return gravando.catch((e) => { aviso(e.message, true); });
  };
  const desenhar = () => {
    lista.replaceChildren(...(itens.length ? itens.map((i, n) => {
      const qtd = el("input", { inputMode: "numeric", value: i.quantidade, "aria-label": `Quantidade de ${i.nome}` });
      const mudar = (v) => { i.quantidade = Math.min(10000, Math.max(1, v || 1)); salvar(); };
      qtd.addEventListener("change", () => mudar(Number(qtd.value.replace(/\D/g, ""))));
      const sel = el("select", { class: "campo", "aria-label": `Como vai ${i.nome}` }, i.modalidades.map((m) => el("option", { value: m.modalidade, selected: m.modalidade === i.modalidade }, `${m.nome} · ${reais(m.valor_centavos)}`)));
      sel.addEventListener("change", () => { i.modalidade = sel.value; salvar(); });
      return el("div", { class: "item" },
        el("div", { class: "linha" }, el("strong", { class: "cresce" }, i.nome), el("strong", { class: "num" }, reais(precoDe(i) * i.quantidade))),
        sel,
        el("div", { class: "linha" },
          el("div", { class: "quantidade" },
            el("button", { type: "button", "aria-label": "Menos", onclick: () => mudar(i.quantidade - 1) }, icone("minus", "p")), qtd,
            el("button", { type: "button", "aria-label": "Mais", onclick: () => mudar(i.quantidade + 1) }, icone("plus", "p"))),
          el("span", { class: "cresce" }),
          botaoIcone("trash-2", `Tirar ${i.nome}`, () => { itens.splice(n, 1); salvar(); }, "perigo vazado")));
    }) : [el("p", { class: "fraco" }, "Nenhum item ainda. O robô preenche quando o cliente mandar a lista, ou adicione abaixo.")]));
    total.replaceChildren(el("span", {}, "Total"), el("span", { class: "num" }, reais(itens.reduce((s, i) => s + precoDe(i) * i.quantidade, 0))));
    enviar.disabled = !itens.length || !c.mensagens.length;
  };

  const sugestoes = el("div", { class: "sugestoes", hidden: true });
  const busca = el("input", { class: "campo", type: "search", placeholder: "Adicionar produto", "aria-label": "Adicionar produto", autocomplete: "off" });
  let espera;
  busca.addEventListener("input", () => {
    clearTimeout(espera);
    espera = setTimeout(() => tentar(async () => {
      const q = busca.value.trim();
      if (!q) { sugestoes.hidden = true; return; }
      const achados = await pedir(`/api/produtos?q=${encodeURIComponent(q)}&comercio=${c.comercio ? 1 : 0}`);
      if (q !== busca.value.trim()) return;
      sugestoes.replaceChildren(...(achados.length ? achados.slice(0, 8).filter((p) => p.modalidades.length).map((p) => el("button", {
        type: "button",
        onclick: () => {
          const m = p.modalidades.find((x) => x.modalidade === "EMBALAGEM_NORMAL") || p.modalidades[0];
          const igual = itens.find((i) => i.codigo === p.codigo && i.modalidade === m.modalidade);
          if (igual) igual.quantidade += 1; else itens.push({ ...p, modalidade: m.modalidade, quantidade: 1 });
          busca.value = "";
          sugestoes.hidden = true;
          salvar();
        },
      }, p.nome, el("span", { class: "fraco" }, ` ${p.modalidades.map((m) => reais(m.valor_centavos)).join(" · ")}`))) : [el("p", { class: "fraco" }, "Nenhum produto com esse nome.")]));
      sugestoes.hidden = false;
    }), 200);
  });

  const enviar = botao([icone("send-horizontal", "p"), "Enviar orçamento"], async () => {
    await gravando; await pedir(rota(c.id, "orcamento"), {}); mostrarLado("papo"); aviso("Orçamento enviado."); await carregarConversa(); }, "principal inteiro");
  const comercio = el("input", { type: "checkbox", checked: c.comercio });
  comercio.addEventListener("change", () => tentar(async () => { await pedir(rota(c.id, "comercio"), { comercio: comercio.checked }); comercio.blur(); await carregarConversa(); }));
  const ignorar = c.modo === "ignorar" || c.canal === "teste" ? null : botao("Não atender este contato", async () => {
    if (!(await perguntar({ titulo: "Desligar o robô para este contato?", texto: "Ele vai ignorar as mensagens desta pessoa. Dá para ligar de novo quando quiser.", confirmar: "Desligar aqui", perigo: true }))) return;
    await pedir(rota(c.id, "modo"), { modo: "ignorar" });
  }, "vazado");
  desenhar();
  return [el("div", {}, el("h2", {}, "Pedido"), el("p", { class: "fraco" }, ETAPAS[c.etapa])),
    c.naoAchei.length ? el("p", { class: "nota alerta" }, icone("triangle-alert", "p"), `Não achei no catálogo: ${c.naoAchei.join(", ")}`) : null,
    lista, el("div", {}, busca, sugestoes), linhasDeEntrega(c.entrega), cadastroNaConversa(c),
    c.canal === "teste" ? null : el("label", { class: "liga" }, el("span", {}, el("strong", {}, "Cliente de comércio"), el("span", { class: "fraco" }, "Libera os preços de comércio.")), comercio),
    ignorar, el("div", { class: "fechar-pedido" }, total, enviar)].filter(Boolean);
}

// ---------- pedidos ----------

const lerTaxa = (t) => {
  const limpo = t.trim().replace(/^R\$\s*/, "").replace(",", ".");
  if (!limpo) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(limpo)) throw new Error("Taxa inválida. Exemplo: 8,00");
  return Math.round(Number(limpo) * 100);
};

function cartaoPedido(p, comConversa = true) {
  const e = p.entrega;
  const pagamento = { pix: "Pix", dinheiro: "Dinheiro", cartao: "Cartão" }[e.pagamento];
  const [cor, texto] = { aguardando: ["alerta", "Para aprovar"], aprovado: ["ok", "Aprovado"], recusado: ["perigo", "Recusado"], cancelado: ["", "Cancelado para corrigir"] }[p.situacao];
  const taxa = el("input", { class: "campo", inputMode: "decimal", placeholder: "Vazio = a combinar", value: p.taxa_centavos === null ? "" : (p.taxa_centavos / 100).toFixed(2).replace(".", ",") });
  const esperandoLoja = p.situacao === "aguardando";
  return el("article", { class: "quadro" },
    el("div", {}, el("div", { class: "linha" }, el("h2", { class: "cresce" }, p.cliente), el("span", { class: `etiqueta ${cor}` }, texto), comConversa ? ligar(p.telefone, p.cliente) : null),
      el("p", { class: "fraco" }, [`Nº ${p.id}`, hora(p.criado_em), telefone(p.telefone), p.quem && `por ${p.quem}`, p.no_programa && "já no programa da loja"].filter(Boolean).join(" · "))),
    el("ul", { class: "itens-pedido" }, p.itens.map((i) => el("li", {}, el("span", { class: "num" }, `${i.quantidade}×`), el("span", {}, i.nome), el("span", { class: "num" }, reais(i.subtotal_centavos)), el("span", { class: "fraco" }, i.descricao)))),
    e.tipo ? el("div", { class: "detalhes" },
      el("p", {}, icone(e.tipo === "entrega" ? "truck" : "store"), e.tipo === "entrega"
        ? el("a", { href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.endereco)}`, target: "_blank", rel: "noreferrer", title: "Abrir no mapa" }, e.endereco) : "Vai retirar na loja"),
      el("p", {}, icone("banknote"), pagamento ? `${pagamento}${e.troco_para_centavos ? `, troco para ${reais(e.troco_para_centavos)}` : ""}` : el("strong", {}, "Pergunte a forma de pagamento"))) : null,
    esperandoLoja && e.tipo === "entrega" ? el("label", { class: "rotulo" }, "Taxa de entrega (R$)", taxa) : null,
    el("div", {}, !esperandoLoja && p.taxa_centavos ? el("p", { class: "fraco" }, `Com taxa de entrega de ${reais(p.taxa_centavos)}`) : null,
      el("div", { class: "total" }, el("span", {}, esperandoLoja && e.tipo === "entrega" ? "Produtos" : "Total"), el("span", { class: "num" }, reais(p.subtotal_centavos + (esperandoLoja ? 0 : p.taxa_centavos || 0))))),
    esperandoLoja ? el("div", { class: "linha" },
      botao([icone("check", "p"), "Aprovar"], async () => { await pedir(`/api/pedidos/${p.id}/aprovar`, e.tipo === "entrega" ? { taxa: lerTaxa(taxa.value) } : {}); aviso("Pedido aprovado. O cliente foi avisado."); document.activeElement.blur(); await depoisDeDecidir(); }, "principal cresce"),
      botao("Recusar", async () => {
        const motivo = await perguntar({ titulo: `Recusar o pedido de ${p.cliente}?`, rotulo: "Motivo (o cliente vai ler)", texto: "Pode deixar vazio.", confirmar: "Recusar pedido", perigo: true });
        if (motivo === null) return;
        await pedir(`/api/pedidos/${p.id}/recusar`, { motivo });
        document.activeElement.blur();
        await depoisDeDecidir();
      }, "perigo")) : null,
    esperandoLoja ? botao([icone("pencil", "p"), "Cancelar e corrigir"], async () => {
      if (!(await perguntar({ titulo: "Cancelar para corrigir?", texto: "O cliente não é avisado agora. O pedido volta para a conversa: corrija os produtos e mande de novo para ele confirmar.", confirmar: "Cancelar e corrigir" }))) return;
      await pedir(`/api/pedidos/${p.id}/corrigir`, {});
      document.activeElement.blur();
      pedidos = await pedir("/api/pedidos");
      aberta = p.conversa_id;
      conversa = null;
      irPara("conversas");
      await carregarConversa();
      mostrarLado("pedido");
    }, "inteiro") : null,
    comConversa ? el("button", { type: "button", class: "botao vazado", onclick: () => { aberta = p.conversa_id; conversa = null; lado = "papo"; irPara("conversas"); } }, icone("message-circle", "p"), "Ver conversa") : null);
}

async function depoisDeDecidir() {
  pedidos = await pedir("/api/pedidos");
  if (tela === "pedidos") desenharPedidos();
  else if (aberta) await carregarConversa();
}

function desenharPedidos() {
  const abertos = pedidos.filter((p) => p.situacao === "aguardando");
  const decididos = pedidos.filter((p) => p.situacao !== "aguardando");
  const grupo = (lista) => el("div", { class: "pedidos" }, lista.map((p) => cartaoPedido(p)));
  const t = document.getElementById("tela");
  const rolagem = t.scrollTop;
  t.replaceChildren(el("header", { class: "topo" }, el("h1", {}, "Pedidos")),
    !pedidos.length ? el("div", { class: "vazio" }, icone("clipboard-list"), el("h2", {}, "Nenhum pedido ainda"), el("p", {}, "Quando o cliente confirmar o orçamento, o pedido aparece aqui para aprovar."))
      : el("div", { class: "pagina" }, el("h2", {}, abertos.length ? `Para aprovar (${abertos.length})` : "Nada para aprovar agora"), abertos.length ? grupo(abertos) : null, decididos.length ? [el("h2", {}, "Já decididos"), grupo(decididos)] : null));
  t.scrollTop = rolagem;
}

// ---------- ajustes ----------

let aoMudarSituacao = null;       // a parte aberta que mostra o estado do robô se redesenha por aqui
let instalarNoTelefone = null;    // o navegador ofereceu instalar (só com HTTPS)
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); instalarNoTelefone = e; });

const salvarOpcao = (m) => tentar(async () => { await pedir("/api/opcoes", m); aviso("Salvo."); });
const escolhas = (o, chave, titulo, lista, aoMudar) => el("fieldset", { class: "escolhas" }, el("legend", {}, titulo), lista.map(([valor, texto, dica]) => el("label", { class: "escolha" },
  el("input", { type: "radio", name: chave, checked: o[chave] === valor, onchange: () => (aoMudar ? aoMudar(valor) : salvarOpcao({ [chave]: valor })) }),
  el("span", {}, texto, dica ? el("span", { class: "fraco" }, dica) : null))));
const rotulo = (texto, campo, dica) => el("label", { class: "rotulo" }, texto, campo, dica ? el("span", { class: "fraco" }, dica) : null);

const SECOES = [
  { id: "atendimento", figura: "bot", titulo: "Atendimento", resumo: "O que o robô faz sozinho", dono: true, montar: secaoAtendimento },
  { id: "respostas", figura: "message-square-text", titulo: "Respostas e frases", resumo: "O que o robô responde e as frases da equipe", dono: true, montar: secaoRespostas },
  { id: "whatsapp", figura: "message-circle", titulo: "WhatsApp", resumo: () => (situacao && situacao.whatsapp.conectado ? "Conectado" : "Desconectado"), dono: true, montar: secaoWhatsapp },
  { id: "celular", figura: "smartphone", titulo: "Usar no celular", resumo: "Atalho na tela do telefone", montar: secaoCelular },
  { id: "audio", figura: "mic", titulo: "Áudio", resumo: () => (situacao && situacao.audio ? "Pronto para ouvir" : "Falta instalar"), dono: true, montar: secaoAudio },
  { id: "pessoas", figura: "users", titulo: "Quem usa o painel", resumo: "Dono e vendedores", dono: true, montar: secaoPessoas },
  { id: "programa", figura: "link", titulo: "Programa da loja", resumo: "Chave para o Televendas", dono: true, montar: secaoPrograma },
];

function abrirSecao(id) { secao = id; irPara("ajustes"); }

function desenharAjustes() {
  aoMudarSituacao = null;
  const visiveis = SECOES.filter((s) => !s.dono || eu.papel === "dono");
  const atual = visiveis.find((s) => s.id === secao);
  const detalhe = el("section", { class: "detalhe" });
  document.getElementById("tela").replaceChildren(el("div", { class: `divisao${atual ? " aberta" : ""}` },
    el("div", { class: "lista" }, el("header", { class: "topo" }, el("h1", {}, "Ajustes")),
      visiveis.map((s) => el("button", { type: "button", class: "lista-item", "aria-current": String(s === atual), onclick: () => abrirSecao(s.id) },
        icone(s.figura), el("span", { class: "meio" }, el("strong", {}, s.titulo), el("span", { class: "fraco previa" }, typeof s.resumo === "function" ? s.resumo() : s.resumo)), icone("chevron-right", "p"))),
      eu.papel === "dono" ? el("button", { type: "button", class: "lista-item", onclick: abrirTeste }, icone("flask-conical"), el("span", { class: "meio" }, el("strong", {}, "Testar o robô"), el("span", { class: "fraco previa" }, "Converse com ele sem usar o WhatsApp")), icone("chevron-right", "p")) : null,
      el("button", { type: "button", class: "lista-item", onclick: () => tentar(async () => { await pedir("/api/sair", {}); eu = null; aberta = null; secao = null; await iniciar(); }) }, icone("log-out"), el("span", { class: "meio" }, el("strong", {}, "Sair"), el("span", { class: "fraco previa" }, `Você entrou como ${eu.nome}`)))),
    detalhe));
  if (!atual) { detalhe.append(el("div", { class: "vazio" }, icone("settings"), el("p", {}, "Escolha o que você quer ajustar."))); return; }
  const corpo = el("div", { class: "ajuste" });
  detalhe.append(el("header", { class: "topo" }, botaoIcone("arrow-left", "Voltar", voltar, "vazado voltar"), el("h1", {}, atual.titulo)), el("div", { class: "rolagem" }, corpo));
  tentar(() => atual.montar(corpo));
}

async function secaoAtendimento(corpo) {
  const o = await pedir("/api/opcoes");
  const taxa = el("input", { class: "campo", inputMode: "decimal", placeholder: "Vazio = a combinar", value: o.taxaEntregaCentavos === null ? "" : (o.taxaEntregaCentavos / 100).toFixed(2).replace(".", ",") });
  taxa.addEventListener("change", () => tentar(async () => { await pedir("/api/opcoes", { taxaEntregaCentavos: lerTaxa(taxa.value) }); aviso("Salvo."); }));
  const numero = (chave, texto, dica) => rotulo(texto, el("input", { class: "campo", type: "number", inputMode: "numeric", value: o[chave], onchange: (e) => salvarOpcao({ [chave]: Number(e.target.value) }) }), dica);
  corpo.append(
    el("label", { class: "liga" }, el("span", {}, el("strong", {}, "Robô ligado"), el("span", { class: "fraco" }, "Desligado, as mensagens só aparecem no painel.")), el("input", { type: "checkbox", role: "switch", checked: o.roboLigado, onchange: (e) => salvarOpcao({ roboLigado: e.target.checked }) })),
    escolhas(o, "envioOrcamento", "Quando o cliente termina a lista", [["automatico", "Mostrar os valores na hora", "O robô manda o resumo e o cliente responde SIM."], ["manual", "Esperar alguém conferir e enviar", "O cliente não vê valores antes disso."]]),
    el("p", { class: "nota" }, icone("hand"), "O robô nunca confirma um pedido sozinho. Depois do SIM do cliente, alguém da loja aprova em Pedidos."),
    rotulo("Taxa de entrega padrão (R$)", taxa),
    numero("esperaSegundos", "Espera antes de responder (segundos)", "Junta as mensagens que o cliente manda em seguida."),
    numero("pausaHoras", "Pausa quando alguém assume (horas)", "Depois disso o robô volta a atender aquela conversa."));
}

async function secaoRespostas(corpo) {
  const o = await pedir("/api/opcoes");
  const campos = [
    ["respostaHorario", "Horário", "Ex.: Abrimos de segunda a sábado, das 8h às 20h."], ["respostaEndereco", "Onde fica", "Ex.: QE 40, Guará 2, ao lado da padaria."],
    ["respostaEntrega", "Entrega", "Ex.: Entregamos no Guará e no Park Way. A taxa depende do endereço."], ["respostaPagamento", "Pagamento", "Ex.: Aceitamos Pix, dinheiro e cartão."],
  ].map(([chave, titulo, exemplo]) => [chave, titulo, el("textarea", { class: "campo", rows: 2, maxLength: 600, placeholder: exemplo, value: o[chave] })]);
  const frases = el("textarea", { class: "campo", rows: 5, maxLength: 3000, value: o.frasesProntas });
  corpo.append(el("p", {}, "Quando o cliente perguntar sobre um destes assuntos, o robô manda o seu texto. Se estiver vazio, ele chama alguém da loja."),
    ...campos.map(([, titulo, campo]) => rotulo(titulo, campo)),
    rotulo("Frases da equipe", frases, "Uma por linha. Aparecem ao lado do campo de mensagem, junto das respostas acima."),
    botao("Salvar", async () => { await pedir("/api/opcoes", { frasesProntas: frases.value.trim(), ...Object.fromEntries(campos.map(([chave, , campo]) => [chave, campo.value.trim()])) }); aviso("Respostas salvas."); }, "principal"));
}

async function secaoWhatsapp(corpo) {
  const o = await pedir("/api/opcoes");
  const estado = el("div", { class: "grupo" });
  const mostrar = () => {
    const w = situacao.whatsapp;
    estado.replaceChildren(el("p", { class: `nota ${w.conectado ? "ok" : "alerta"}` }, icone(w.conectado ? "circle-check" : "triangle-alert"),
      w.conectado ? `Conectado${w.numero ? `: ${telefone(w.numero)}` : ""}` : w.qr ? "Falta ler o QR Code" : `Desconectado${o.canal === "nenhum" ? "" : ` (${w.situacao})`}`),
    ...(w.qr ? [el("img", { class: "qr", src: w.qr, alt: "QR Code para conectar o WhatsApp" }), el("ol", { class: "passos" }, el("li", {}, "Abra o WhatsApp no celular da loja."), el("li", {}, "Toque em Aparelhos conectados > Conectar um aparelho."), el("li", {}, "Aponte a câmera para este código."))] : []));
  };
  if (!situacao) situacao = await pedir("/api/situacao");
  aoMudarSituacao = mostrar;
  mostrar();
  corpo.append(estado, escolhas(o, "canal", "Como conectar", [
    ["nenhum", "Desligado"], ["qrcode", "QR Code", "Não é oficial: o WhatsApp pode bloquear o número. Comece com um chip de teste."], ["oficial", "API oficial da Meta", "Precisa de conta na Meta e de um endereço público."]],
  async (valor) => {
    if (valor === "qrcode" && !(await perguntar({ titulo: "Conectar por QR Code?", texto: "Esta conexão não é oficial e o WhatsApp pode bloquear o número. Use um chip de teste primeiro.", confirmar: "Continuar" }))) { desenharAjustes(); return; }
    await salvarOpcao({ canal: valor });
    situacao = await pedir("/api/situacao");
    desenharAjustes();
  }),
  o.canal === "qrcode" ? botao("Desconectar este número", async () => {
    if (!(await perguntar({ titulo: "Desconectar o WhatsApp?", texto: "Para voltar, será preciso ler o QR Code de novo.", confirmar: "Desconectar", perigo: true }))) return;
    await pedir("/api/whatsapp/desconectar", {});
    situacao = await pedir("/api/situacao");
    desenharAjustes();
  }, "perigo") : "");
}

async function secaoCelular(corpo) {
  const enderecos = await pedir("/api/celular");
  const iphone = /iPhone|iPad/.test(navigator.userAgent);
  const android = /Android/.test(navigator.userAgent);
  const passos = {
    android: ["Android (Chrome)", ["Toque nos três pontinhos, no alto.", "Toque em Adicionar à tela inicial.", "Confirme. O ícone Pedidos aparece junto dos outros aplicativos."]],
    iphone: ["iPhone (Safari)", ["Toque no botão Compartilhar.", "Role e toque em Adicionar à Tela de Início.", "Toque em Adicionar."]],
  };
  const guia = ([titulo, lista]) => el("div", { class: "grupo" }, el("h2", {}, titulo), el("ol", { class: "passos" }, lista.map((t) => el("li", {}, t))));
  if (matchMedia("(display-mode: standalone)").matches && (android || iphone)) corpo.append(el("p", { class: "nota ok" }, icone("circle-check"), "Você já está usando pelo atalho."));
  if (instalarNoTelefone) corpo.append(botao([icone("download", "p"), "Instalar neste aparelho"], async () => { await instalarNoTelefone.prompt(); instalarNoTelefone = null; desenharAjustes(); }, "principal"));
  if (!android && !iphone) {
    corpo.append(enderecos.length ? el("div", { class: "grupo" }, el("h2", {}, "1. Abra no telefone"), el("p", {}, enderecos[0].fora ? "Aponte a câmera do telefone para o código. Funciona em qualquer lugar." : "Conecte o telefone no Wi-Fi da loja e aponte a câmera para o código."),
      el("img", { class: "qr", src: enderecos[0].qr, alt: "QR Code com o endereço do painel" }), ...enderecos.map((e) => el("div", { class: "linha" }, el("span", { class: "chave cresce" }, e.url), botaoIcone("copy", "Copiar endereço", () => copiar(e.url)))))
      : el("p", { class: "nota alerta" }, icone("triangle-alert"), "Este computador não está em nenhuma rede. Conecte no Wi-Fi ou no cabo da loja."), el("h2", {}, "2. Crie o atalho"));
  } else corpo.append(el("p", {}, "Crie um atalho para abrir o painel como se fosse um aplicativo."));
  corpo.append(...(iphone ? [guia(passos.iphone)] : android ? [guia(passos.android)] : [guia(passos.android), guia(passos.iphone)]));
  if (eu.papel === "dono") {
    const o = await pedir("/api/opcoes");
    const campo = el("input", { class: "campo", type: "url", inputMode: "url", placeholder: "https://pedidos.minhaloja.com.br", value: o.enderecoPublico });
    corpo.append(rotulo("Endereço para usar fora da loja", campo, "Opcional. Precisa começar com https:// e apontar para este computador. Vazio, o painel só abre no Wi-Fi da loja."),
      botao("Salvar endereço", async () => { await pedir("/api/opcoes", { enderecoPublico: campo.value.trim().replace(/\/+$/, "") }); aviso("Endereço salvo."); desenharAjustes(); }));
  }
}

async function secaoAudio(corpo) {
  if (!situacao) situacao = await pedir("/api/situacao");
  const mostrar = () => {
    const i = situacao.instalacaoAudio;
    const baixando = i && !i.erro;
    const instalar = (qual, texto, classe) => botao(texto, async () => { await pedir("/api/audio/instalar", { qual }); }, classe);
    corpo.replaceChildren(
      el("p", { class: `nota ${situacao.audio ? "ok" : "alerta"}` }, icone(situacao.audio ? "circle-check" : "triangle-alert"), situacao.audio ? "O robô está pronto para ouvir áudios." : "Falta instalar o que transforma áudio em texto."),
      el("p", {}, "A transcrição acontece no computador da loja. O áudio não vai para nenhum serviço e é apagado em seguida."),
      ...(baixando ? [el("div", { class: "grupo" }, el("p", {}, `Baixando… ${i.porcento}%`), el("progress", { max: 100, value: i.porcento, "aria-label": "Andamento" }))] : [
        i ? el("p", { class: "nota alerta", role: "alert" }, icone("triangle-alert"), `Não deu certo: ${i.erro}`) : "",
        el("div", { class: "linha" }, instalar("grande", situacao.audio ? "Baixar de novo (574 MB)" : "Instalar (574 MB)", situacao.audio ? "" : "principal"), instalar("pequeno", "Versão leve (190 MB)", "")),
        el("p", { class: "fraco" }, "A versão leve responde mais rápido em computador fraco, mas erra mais.")]));
  };
  aoMudarSituacao = mostrar;
  mostrar();
}

async function secaoPessoas(corpo) {
  const pessoas = await pedir("/api/usuarios");
  const nome = el("input", { class: "campo", autocomplete: "off" });
  const senha = el("input", { class: "campo", type: "password", autocomplete: "new-password" });
  const papel = el("select", { class: "campo" }, el("option", { value: "vendedor" }, "Vendedor (conversas e pedidos)"), el("option", { value: "dono" }, "Dono (tudo)"));
  corpo.append(
    el("div", { class: "grupo" }, pessoas.map((p) => el("div", { class: "linha" }, icone("user-round"), el("span", { class: "cresce" }, el("strong", {}, p.nome), el("span", { class: "fraco" }, p.papel === "dono" ? " · dono" : " · vendedor")),
      p.id === eu.id ? el("span", { class: "etiqueta" }, "Você") : botaoIcone("trash-2", `Remover ${p.nome}`, async () => {
        if (!(await perguntar({ titulo: `Remover o acesso de ${p.nome}?`, texto: "A pessoa sai do painel na hora.", confirmar: "Remover", perigo: true }))) return;
        await pedir(`/api/usuarios/${p.id}/remover`, {});
        desenharAjustes();
      }, "perigo vazado")))),
    el("h2", {}, "Adicionar pessoa"), rotulo("Nome", nome), rotulo("Senha", senha, "Pelo menos 8 caracteres."), rotulo("O que pode ver", papel),
    botao("Criar acesso", async () => { await pedir("/api/usuarios", { nome: nome.value, senha: senha.value, papel: papel.value }); desenharAjustes(); aviso("Acesso criado."); }, "principal"));
}

async function secaoPrograma(corpo) {
  const { chavePrograma } = await pedir("/api/opcoes");
  corpo.append(el("p", {}, "Os pedidos aprovados aparecem em Vendas, no programa da loja."),
    el("ol", { class: "passos" }, el("li", {}, "No programa, abra Configurações > Robô do WhatsApp."), el("li", {}, "Em endereço, use ", el("strong", {}, `http://localhost:${location.port || 3210}`), " se for neste mesmo computador."), el("li", {}, "Cole a chave abaixo e salve.")),
    el("div", { class: "chave" }, chavePrograma), botao([icone("copy", "p"), "Copiar chave"], () => copiar(chavePrograma)),
    el("p", { class: "fraco" }, "Quem tem a chave lê os pedidos aprovados. Não mande para ninguém."));
}

// iPhone: o teclado cobre a página sem avisar o CSS; aqui o painel encolhe junto
if (window.visualViewport) visualViewport.addEventListener("resize", () => {
  const teclado = innerHeight - visualViewport.height > 120 && visualViewport.scale === 1;
  document.documentElement.style.setProperty("--alto", teclado ? `${visualViewport.height}px` : "100dvh");
  if (teclado) scrollTo(0, 0);
});

document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && eu) agendarAtualizacao(aberta); });
iniciar();
