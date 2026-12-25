"use strict";

// Aba Chatbot. O painel do robô é desenhado pelo programa (main.js) por cima da caixa #chatbot-area;
// aqui a tela só diz onde ele cabe e mostra a escolha inicial, a espera e os erros.

let estadoChatbot = { modo: null, situacao: "escolher", mensagem: "" };

function informarAreaChatbot() {
  const caixa = document.getElementById("chatbot-area");
  // com uma janela aberta por cima, o painel sai da frente
  const visivel = telaAtual === "chatbot" && estadoChatbot.situacao === "ligado" && !document.querySelector("dialog[open]");
  const { x, y, width, height } = caixa.getBoundingClientRect();
  window.loja.areaChatbot(visivel ? { x, y, width, height } : null).catch(() => {});
}

function mostrarEstadoChatbot(estado) {
  estadoChatbot = estado;
  const contador = document.getElementById("contador-chatbot");
  contador.textContent = estado.esperando;
  contador.hidden = !estado.esperando;
  const ligado = estado.situacao === "ligado";
  document.getElementById("chatbot-area").hidden = !ligado;
  const caixa = document.getElementById("chatbot-aviso");
  // não troca a tela de quem está escolhendo quando chega um estado igual
  if (caixa.dataset.situacao !== `${estado.situacao}${estado.mensagem}`) {
    caixa.dataset.situacao = `${estado.situacao}${estado.mensagem}`;
    substituir(caixa, ligado ? null : telaDoEstadoChatbot(estado));
  }
  caixa.hidden = ligado;
  informarAreaChatbot();
}

function telaDoEstadoChatbot(estado) {
  if (estado.situacao === "ligando") return el("div", { class: "chatbot-centro", role: "status" }, el("h1", {}, "Ligando o chatbot…"), el("p", {}, "Na primeira vez pode demorar alguns minutos."));
  if (estado.situacao === "telefone") return el("div", { id: "painel-telefone", class: "painel-telefone" });
  if (estado.situacao === "erro") {
    return el("div", { class: "chatbot-centro" }, el("h1", {}, estado.modo === "outro" ? "Não consegui abrir o chatbot" : "O chatbot não ligou"), el("p", {}, estado.mensagem),
      el("div", { class: "linha-acoes" },
        el("button", { type: "button", class: "botao botao-principal", onclick: () => window.loja.tentarChatbot().catch((erro) => aviso(erroDoPrograma(erro), true)) }, "Tentar de novo"),
        el("button", { type: "button", class: "botao botao-secundario", onclick: () => mostrarTela("configuracoes") }, "Abrir Configurações")));
  }
  return el("div", { class: "chatbot-centro" },
    el("h1", {}, "Onde o chatbot vai funcionar?"),
    el("p", {}, "Só um computador da loja cuida do WhatsApp. Ele precisa ficar ligado; os outros computadores e os telefones usam o chatbot através dele."),
    el("div", { class: "chatbot-escolhas" },
      el("button", { type: "button", class: "chatbot-escolha", onclick: rodarChatbotAqui }, icone("monitor"),
        el("strong", {}, "Neste computador"), el("span", {}, "Escolha no computador que fica ligado durante o expediente.")),
      el("button", { type: "button", class: "chatbot-escolha", onclick: usarChatbotDeOutro }, icone("externo"),
        el("strong", {}, "Já funciona em outro"), el("span", {}, "Este computador só abre as conversas e os pedidos."))));
}

// No telefone o painel abre dentro da própria aba, já com a pessoa que está usando: não pede outra senha.
let painelDe = null;
const HORAS_DO_PAINEL = 10;      // a entrada no painel vale 12 horas

function esquecerPainel() {
  painelDe = null;
  const caixa = document.getElementById("painel-telefone");
  if (caixa) caixa.replaceChildren();
}

async function abrirPainelNoTelefone() {
  const caixa = document.getElementById("painel-telefone");
  if (!caixa || (painelDe && painelDe.codigo === pessoa.codigo && Date.now() - painelDe.em < HORAS_DO_PAINEL * 3600000)) return;
  esquecerPainel();
  caixa.append(el("p", { class: "fraco", role: "status" }, "Abrindo as conversas…"));
  try {
    await window.loja.entrarNoPainel();
    painelDe = { codigo: pessoa.codigo, em: Date.now() };
    caixa.replaceChildren(el("iframe", { src: "/", title: "Conversas do WhatsApp" }));
  } catch (erro) {
    caixa.replaceChildren(el("p", { class: "mensagem erro" }, erroDoPrograma(erro)), el("button", { type: "button", class: "botao botao-principal", onclick: comAviso(abrirPainelNoTelefone) }, "Tentar de novo"));
  }
}

async function rodarChatbotAqui() {
  try {
    if (!(await garantirAdmin({ permissao: "proprietario", motivo: "Só o proprietário escolhe onde o chatbot funciona." }))) return;
    await window.loja.rodarChatbotAqui(true);
  } catch (erro) {
    aviso(erroDoPrograma(erro), true);
  } finally {
    if (telaAtual !== "configuracoes") window.loja.sair().catch(() => {});
  }
}

function usarChatbotDeOutro() {
  const endereco = el("input", { class: "campo", type: "text", maxLength: 200, placeholder: "http://192.168.0.10:3210" });
  const chave = el("input", { class: "campo", type: "password", autocomplete: "off" });
  abrirModal({
    titulo: "Ligar este computador à loja",
    descricao: "No computador do chatbot, abra o WhatsApp e depois Ajustes. O endereço está em \"Usar no celular\" e a chave em \"Programa da loja\". De casa, use o endereço que começa com https://.",
    corpo: el("div", { class: "formulario" }, el("div", { class: "grade" }, rotulo("Endereço", endereco, { classe: "c6" }), rotulo("Chave", chave, { classe: "c6" }))),
    acoes: [{ texto: "Cancelar" }, {
      texto: "Conectar", principal: true, textoEsperando: "Conectando…",
      aoClicar: async (modal) => {
        const { temProprietario } = await window.loja.estadoAdmin();
        if (temProprietario && !(await garantirAdmin({ permissao: "proprietario", motivo: "Só o proprietário escolhe onde o chatbot funciona." }))) return;
        await window.loja.salvarRobo({ endereco: endereco.value, chave: chave.value });
        window.loja.sair().catch(() => {});
        modal.fechar();
        aviso("Ligado à loja. Os funcionários e os pedidos são os mesmos de lá.");
        if (telaAtual === "configuracoes") abrirTelaConfiguracoes();
      },
    }],
  });
}

// Funcionários e relatórios iguais na loja e em casa, com o GitHub no lugar do servidor
function ligarPeloGithub({ repositorioDados }) {
  const token = el("input", { class: "campo", type: "password", autocomplete: "off", placeholder: "github_pat_…" });
  abrirModal({
    titulo: "Ligar pelo GitHub",
    descricao: "Faça o mesmo em cada computador: no da loja e no de casa. Os dados ficam num repositório privado.",
    corpo: el("div", { class: "formulario" },
      el("ol", { class: "passos pequeno" },
        el("li", {}, "No site do GitHub: foto do perfil → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token."),
        el("li", {}, `Repository access: Only select repositories → ${repositorioDados}.`),
        el("li", {}, "Permissions → Repository permissions → Contents: Read and write."),
        el("li", {}, "Gere, copie o token e cole abaixo.")),
      el("div", { class: "grade" }, rotulo("Token", token, { classe: "c6", obrigatorio: true }))),
    acoes: [{ texto: "Cancelar" }, {
      texto: "Ligar", principal: true, textoEsperando: "Ligando…",
      aoClicar: async (modal) => {
        const { temProprietario } = await window.loja.estadoAdmin();
        if (temProprietario && !(await garantirAdmin({ permissao: "proprietario", motivo: "Só o proprietário liga este computador à loja." }))) return;
        await window.loja.ligarNuvem(token.value);
        modal.fechar();
        aviso("Ligado. Os funcionários são os mesmos em todos os computadores ligados.");
        if (telaAtual === "configuracoes") abrirTelaConfiguracoes();
      },
    }],
  });
}

window.loja.aoMudarChatbot(mostrarEstadoChatbot);
new ResizeObserver(informarAreaChatbot).observe(document.getElementById("chatbot-area"));
window.addEventListener("resize", informarAreaChatbot);
new MutationObserver(informarAreaChatbot).observe(document.body, { childList: true });     // janelas (modais) entram e saem do body
window.loja.estadoChatbot().then(mostrarEstadoChatbot).catch(() => {});
