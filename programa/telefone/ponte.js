"use strict";

// No telefone não há preload.js: este arquivo dá à tela o mesmo window.loja, só que pela rede (telefone.js responde).
// CANAIS vem de canais.js, feito a partir do preload.js.

(() => {
  async function chamar(canal, dados) {
    let resposta;
    try {
      resposta = await fetch(`api/${encodeURIComponent(canal)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados) });
    } catch { throw new Error("Sem ligação com a loja. Confira a internet ou o Wi-Fi."); }
    const corpo = await resposta.json().catch(() => ({}));
    if (resposta.status === 401) mostrarBloqueio();
    if (!resposta.ok) throw new Error(corpo.erro || "A loja não respondeu direito. Tente de novo.");
    return corpo.valor;
  }

  // O QR Code do computador traz o convite no endereço. Ele fica no endereço de propósito: o atalho na tela
  // inicial do iPhone abre com outros cookies e precisa dele para se liberar.
  const [, convite] = location.hash.match(/convite=([a-f0-9]{32})/) || [];
  const pronto = convite ? chamar("liberar", { convite }).catch((erro) => { mostrarBloqueio(erro.message); throw erro; }) : Promise.resolve();
  pronto.catch(() => {});

  let bloqueado = false;
  function mostrarBloqueio(motivo) {
    if (bloqueado) return;
    bloqueado = true;
    const caixa = document.createElement("div");
    caixa.className = "bloqueio";
    const titulo = document.createElement("h1");
    titulo.textContent = "Libere este telefone";
    const texto = document.createElement("p");
    texto.textContent = motivo || "No computador da loja, o dono abre Configurações > Telefones. Aponte a câmera deste telefone para o QR Code que aparece lá.";
    caixa.append(titulo, texto);
    document.body.append(caixa);
  }

  const pedir = async (canal, ...argumentos) => { await pronto; return chamar(canal, { argumentos }); };
  const loja = Object.fromEntries(Object.entries(CANAIS).map(([nome, canal]) => [nome, (...a) => pedir(canal, ...a)]));

  // ---------- o que no telefone é diferente ----------

  const nada = async () => null;
  function baixar({ nome, base64 }) {
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: "application/pdf" }));
    const link = document.createElement("a");
    Object.assign(link, { href: url, download: nome });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return nome;
  }
  Object.assign(loja, {
    telefone: true,
    areaChatbot: nada, tentarChatbot: nada, aoMudarChatbot: () => {}, aoMudarAtualizacao: () => {},
    estadoChatbot: async () => ({ modo: "telefone", situacao: "telefone", mensagem: "", esperando: 0 }),
    estadoAtualizacao: async () => ({ situacao: "em-dia", versaoAtual: "", mensagem: "" }),
    // o PDF é feito no computador e baixa aqui
    abrirPdf: async (id) => baixar(await pedir("orcamentos:pdf", id)),
    abrirNota: async (uid) => baixar(await pedir("nota:pdf", uid)),
    abrirNotaDoDia: async (dia) => baixar(await pedir("relatorio:pdf", dia)),
    entrarNoPainel: () => pedir("chatbot:entrar"),
    // no computador o programa avisa; aqui a página pergunta de minuto em minuto e quando a pessoa volta para ela
    aoMudarCatalogo(avisar) {
      let versao = null;
      const conferir = async () => {
        if (document.visibilityState !== "visible" || bloqueado) return;
        const estado = await pedir("catalogo:estado");
        const nova = JSON.stringify(estado.versao);
        const mudou = versao !== null && nova !== versao;
        versao = nova;
        avisar({ estado, dados: mudou ? (await pedir("catalogo:obter")).dados : null });
      };
      const tentar = () => conferir().catch(() => { /* sem rede: tenta de novo */ });
      setTimeout(tentar, 3000);
      setInterval(tentar, 60000);
      document.addEventListener("visibilitychange", tentar);
    },
  });
  window.loja = loja;
})();
