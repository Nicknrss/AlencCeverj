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
    titulo: "Usar o chatbot de outro computador",
    descricao: "No computador do chatbot, abra Ajustes. O endereço está em \"Usar no celular\" e a chave em \"Programa da loja\".",
    corpo: el("div", { class: "formulario" }, el("div", { class: "grade" }, rotulo("Endereço", endereco, { classe: "c6" }), rotulo("Chave", chave, { classe: "c6" }))),
    acoes: [{ texto: "Cancelar" }, {
      texto: "Conectar", principal: true, textoEsperando: "Conectando…",
      aoClicar: async (modal) => {
        if (!(await garantirAdmin({ permissao: "proprietario", motivo: "Só o proprietário escolhe onde o chatbot funciona." }))) return;
        await window.loja.salvarRobo({ endereco: endereco.value, chave: chave.value });
        window.loja.sair().catch(() => {});
        modal.fechar();
      },
    }],
  });
}

window.loja.aoMudarChatbot(mostrarEstadoChatbot);
new ResizeObserver(informarAreaChatbot).observe(document.getElementById("chatbot-area"));
window.addEventListener("resize", informarAreaChatbot);
new MutationObserver(informarAreaChatbot).observe(document.body, { childList: true });     // janelas (modais) entram e saem do body
window.loja.estadoChatbot().then(mostrarEstadoChatbot).catch(() => {});
