"use strict";

// Ferramentas usadas por todas as abas: formatar dinheiro e datas, montar elementos,
// ícones, avisos e janelas (modais). Os outros arquivos da tela usam estas funções.
// A tela não acessa a internet nem o computador: tudo passa por window.loja (preload.js).

// ---------- dinheiro, datas e texto ----------

function formatarReais(centavos) {
  if (centavos === null || centavos === undefined) return "—";
  const sinal = centavos < 0 ? "-" : "";
  const absoluto = Math.abs(centavos);
  const reais = Math.floor(absoluto / 100).toLocaleString("pt-BR");
  const resto = String(absoluto % 100).padStart(2, "0");
  return `${sinal}R$ ${reais},${resto}`;
}

// "12,50" / "12.5" / "R$ 1.234,50" → 12.5 (reais). Vazio → null. Inválido → erro.
function lerReais(texto) {
  let limpo = String(texto || "").trim().replace(/^R\$\s*/, "");
  if (limpo === "") return null;
  if (limpo.includes(",")) limpo = limpo.replaceAll(".", "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(limpo)) throw new Error(`Valor inválido: "${texto}". Use, por exemplo, 12,50`);
  return Number(limpo);
}

// 12.5 → "12,50" (para colocar num campo)
function reaisParaCampo(valor) {
  return valor === null || valor === undefined ? "" : valor.toFixed(2).replace(".", ",");
}

function formatarData(iso) {
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function formatarHora(iso) {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function normalizar(texto) {
  return String(texto || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function plural(n, singular, varios) {
  return `${n} ${n === 1 ? singular : varios}`;
}

// O Electron coloca "Error invoking remote method ...: Error: " na frente das mensagens do programa.
function erroDoPrograma(erro) {
  return String((erro && erro.message) || erro).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

// ---------- montar elementos ----------

function el(tag, props = {}, ...filhos) {
  const elemento = document.createElement(tag);
  for (const [chave, valor] of Object.entries(props)) {
    if (valor === undefined || valor === null || valor === false) continue;
    if (chave.startsWith("on")) elemento.addEventListener(chave.slice(2), valor);
    else if (chave === "class") elemento.className = valor;
    else if (chave === "role" || chave.includes("-") || chave === "for" || chave === "list") elemento.setAttribute(chave, valor);
    else elemento[chave] = valor;
  }
  for (const filho of filhos.flat()) {
    if (filho === null || filho === undefined || filho === false) continue;
    elemento.append(filho);
  }
  return elemento;
}

// replaceChildren que ignora null/false (o original escreveria "null" na tela)
function substituir(elemento, ...filhos) {
  elemento.replaceChildren(...filhos.flat().filter((f) => f !== null && f !== undefined && f !== false));
}

const DESENHOS = {
  busca: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  fechar: '<path d="M6 6l12 12M18 6L6 18"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  menos: '<path d="M5 12h14"/>',
  lixeira: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  documento: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  certo: '<path d="M5 12l5 5L20 7"/>',
  cadeado: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  etiqueta: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  impressora: '<path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v7H6z"/>',
  lapis: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  lua: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  monitor: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  atualizar: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
  externo: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
};

function icone(nome) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "icone");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = DESENHOS[nome];
  return svg;
}

function atalho(teclas, texto) {
  return el("span", { class: "atalho" }, teclas.map((tecla) => el("kbd", {}, tecla)), texto);
}

// campo com rótulo em cima (formulários)
function rotulo(texto, campo, { classe = "", obrigatorio = false, dica = "" } = {}) {
  return el("label", { class: `rotulo ${classe}` },
    el("span", { class: obrigatorio ? "obrigatorio" : "" }, texto),
    campo,
    dica ? el("span", { class: "dica" }, dica) : null);
}

// botões lado a lado em que só um fica marcado (ex.: tema, % ou R$)
function segmentado(opcoes, valorInicial, aoMudar) {
  let valor = valorInicial;
  const botoes = opcoes.map(({ valor: v, texto, icone: nomeIcone }) =>
    el("button", { type: "button", "aria-pressed": String(v === valor), onclick: () => escolher(v) },
      nomeIcone ? icone(nomeIcone) : null, texto));
  function escolher(v) {
    valor = v;
    botoes.forEach((b, i) => b.setAttribute("aria-pressed", String(opcoes[i].valor === v)));
    aoMudar(v);
  }
  const caixa = el("div", { class: "segmentado", role: "group" }, botoes);
  caixa.valor = () => valor;
  return caixa;
}

// ---------- aviso rápido no rodapé ----------

let temporizadorAviso;
function aviso(texto, erro = false) {
  const caixa = document.getElementById("aviso");
  caixa.textContent = texto;
  caixa.className = erro ? "aviso erro" : "aviso";
  caixa.hidden = false;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => { caixa.hidden = true; }, erro ? 5000 : 2600);
}

// ---------- janelas (modais) ----------
// abrirModal({ titulo, descricao, corpo, acoes, larga }) → { fechar, mensagem(texto, tipo), dialogo }
// Cada ação: { texto, classe, principal, aoClicar(modal) }. aoClicar pode ser async;
// se der erro, a mensagem aparece no rodapé da janela e ela continua aberta.

function abrirModal({ titulo, descricao, corpo, acoes = [], larga = false, aoFechar }) {
  const caixaMensagem = el("div", { class: "mensagem", hidden: true });
  const dialogo = el("dialog", { class: `modal${larga ? " larga" : ""}` });
  // Fecha e avisa quem abriu. Não depende do evento "close" do <dialog>, que o Chromium
  // nem sempre dispara quando há uma janela aberta por cima de outra.
  let fechado = false;
  const finalizar = () => {
    if (fechado) return;
    fechado = true;
    if (dialogo.open) dialogo.close();
    dialogo.remove();
    if (aoFechar) aoFechar();
  };
  const modal = {
    dialogo,
    fechar: finalizar,
    mensagem(texto, tipo = "erro") {
      caixaMensagem.textContent = texto || "";
      caixaMensagem.className = `mensagem ${tipo}`;
      caixaMensagem.hidden = !texto;
    },
  };

  const botoes = acoes.map((acao) => {
    const botao = el("button", { type: acao.principal ? "submit" : "button", class: `botao ${acao.classe || (acao.principal ? "botao-principal" : "botao-secundario")}` }, acao.texto);
    botao.addEventListener("click", async (evento) => {
      evento.preventDefault();
      if (!acao.aoClicar) { modal.fechar(); return; }
      const textoOriginal = botao.textContent;
      botoes.forEach((b) => { b.disabled = true; });
      if (acao.textoEsperando) botao.textContent = acao.textoEsperando;
      modal.mensagem("");
      try {
        await acao.aoClicar(modal);
      } catch (erro) {
        modal.mensagem(erroDoPrograma(erro));
      } finally {
        botoes.forEach((b) => { b.disabled = false; });
        botao.textContent = textoOriginal;
      }
    });
    return botao;
  });

  const formulario = el("form", { method: "dialog", class: "modal-formulario" },
    el("div", { class: "modal-cabecalho" },
      el("div", {}, el("h2", {}, titulo), descricao ? el("p", {}, descricao) : null),
      el("button", { type: "button", class: "botao-icone", ariaLabel: "Fechar", title: "Fechar (Esc)", onclick: () => modal.fechar() }, icone("fechar"))),
    el("div", { class: "modal-corpo" }, corpo),
    el("div", { class: "modal-rodape" }, caixaMensagem, botoes));
  // Enter dentro de um campo = botão principal
  formulario.addEventListener("submit", (evento) => {
    evento.preventDefault();
    const principal = botoes.find((b) => b.type === "submit");
    if (principal && !principal.disabled) principal.click();
  });
  dialogo.append(formulario);
  // Esc
  dialogo.addEventListener("cancel", (evento) => {
    evento.preventDefault();
    finalizar();
  });
  dialogo.addEventListener("close", finalizar);
  document.body.append(dialogo);
  dialogo.showModal();
  const primeiro = dialogo.querySelector(".modal-corpo input:not([readonly]), .modal-corpo select, .modal-corpo textarea");
  if (primeiro) primeiro.focus();
  return modal;
}

// Campos "código do funcionário" + "senha", lado a lado. ler() → { codigo, senha }
function camposCredenciais() {
  const codigo = el("input", { class: "campo", type: "text", autocomplete: "off", maxLength: 10, placeholder: "Ex.: 001" });
  const senha = el("input", { class: "campo", type: "password", autocomplete: "off", placeholder: "Senha" });
  codigo.addEventListener("input", () => { codigo.value = codigo.value.toUpperCase(); });
  return {
    campos: [rotulo("Código do funcionário", codigo, { classe: "c2" }), rotulo("Senha", senha, { classe: "c4" })],
    ler() {
      if (!codigo.value.trim()) throw new Error("Digite o código do funcionário.");
      if (!senha.value) throw new Error("Digite a senha.");
      return { codigo: codigo.value.trim(), senha: senha.value };
    },
  };
}

// Pede código + senha. confirmar({codigo, senha}) faz o trabalho (ex.: entrar); se der erro, a janela continua aberta.
function pedirCredenciais({ titulo, descricao, botao = "Confirmar", confirmar }) {
  return new Promise((resolver) => {
    let resultado = null;
    const credenciais = camposCredenciais();
    abrirModal({
      titulo,
      descricao,
      corpo: el("div", { class: "formulario" }, el("div", { class: "grade" }, credenciais.campos)),
      acoes: [
        { texto: "Cancelar" },
        {
          texto: botao, principal: true, textoEsperando: "Conferindo…",
          aoClicar: async (modal) => {
            resultado = await confirmar(credenciais.ler());
            modal.fechar();
          },
        },
      ],
      aoFechar: () => resolver(resultado),
    });
  });
}

function confirmarAcao({ titulo, descricao, botao = "Confirmar", perigo = false }) {
  return new Promise((resolver) => {
    let ok = false;
    abrirModal({
      titulo, descricao, corpo: null,
      acoes: [
        { texto: "Cancelar" },
        { texto: botao, principal: true, classe: perigo ? "botao-perigo" : "botao-principal", aoClicar: (modal) => { ok = true; modal.fechar(); } },
      ],
      aoFechar: () => resolver(ok),
    });
  });
}

// ---------- sessão de administrador ----------
// Garante que alguém com a permissão entrou (pede a senha se precisar). Devolve a sessão ou null.

async function garantirAdmin({ permissao = "cadastrar", motivo }) {
  const { temProprietario, sessao } = await window.loja.estadoAdmin();
  if (!temProprietario) {
    aviso("Primeiro cadastre o proprietário em Configurações.", true);
    return null;
  }
  const atende = (s) => s && (permissao === "proprietario" ? s.proprietario : s.podeCadastrar);
  if (atende(sessao)) return sessao;
  const nova = await pedirCredenciais({
    titulo: "Entrar como funcionário",
    descricao: motivo,
    botao: "Entrar",
    confirmar: async (credenciais) => {
      const s = await window.loja.entrar(credenciais);
      if (!atende(s)) {
        await window.loja.sair();
        throw new Error(permissao === "proprietario"
          ? `${s.nome} (${s.cargo}) não é proprietário.`
          : `${s.nome} (${s.cargo}) não tem permissão para cadastrar produtos.`);
      }
      return s;
    },
  });
  if (nova) mostrarSessao(nova);
  return nova;
}

// A área do proprietário (Configurações) mostra quem entrou no próprio cartão; aqui não há mais nada a fazer.
function mostrarSessao() {}

async function atualizarSessao() {
  const { sessao } = await window.loja.estadoAdmin();
  return sessao;
}

// ---------- operador do caixa (quem atende; vai em todo orçamento) ----------

let operador = null;

function mostrarOperador(atual) {
  operador = atual;
  const botao = document.getElementById("operador");
  botao.classList.toggle("vazio", !atual);
  document.getElementById("operador-texto").textContent = atual ? `${atual.nome} · ${atual.codigo}` : "Entrar no caixa";
  botao.title = atual ? `No caixa: ${atual.nome} — ${atual.cargo} (código ${atual.codigo}). Clique para trocar.` : "Ninguém no caixa. Clique para entrar.";
}

async function entrarNoCaixa() {
  const novo = await pedirCredenciais({
    titulo: "Entrar no caixa",
    descricao: "Quem vai atender? O nome e o código saem em todo orçamento e pedido.",
    botao: "Entrar",
    confirmar: (credenciais) => window.loja.entrarOperador(credenciais),
  });
  if (novo) {
    mostrarOperador(novo);
    aviso(`${novo.nome} está no caixa.`);
  }
  return novo;
}

// Antes de gerar orçamento/pedido: precisa de alguém no caixa.
async function garantirOperador() {
  const atual = await window.loja.operadorAtual();
  mostrarOperador(atual);
  return atual || entrarNoCaixa();
}

// Clique no operador da barra lateral: trocar ou sair
async function clicarOperador() {
  const atual = await window.loja.operadorAtual();
  if (!atual) { entrarNoCaixa(); return; }
  abrirModal({
    titulo: `No caixa: ${atual.nome}`,
    descricao: `${atual.cargo} · código ${atual.codigo}`,
    corpo: null,
    acoes: [
      { texto: "Sair do caixa", classe: "botao-perigo", aoClicar: async (m) => { await window.loja.sairOperador(); mostrarOperador(null); m.fechar(); aviso("Ninguém no caixa."); } },
      { texto: "Trocar de pessoa", principal: true, aoClicar: (m) => { m.fechar(); entrarNoCaixa(); } },
    ],
  });
}
