"use strict";

// Liga tudo: navegação entre as abas, barra lateral recolhível, atalhos de teclado, operador do caixa,
// avisos que chegam do programa (catálogo novo, versão nova) e o carregamento inicial.
// É o último script da página.

let telaAtual = "consulta";

async function mostrarTela(nome) {
  if (nome === telaAtual && document.body.dataset.tela === nome) return;
  // saindo de Produtos com alterações não salvas: avisa
  if (telaAtual === "produtos" && nome !== "produtos" && !(await podeSairDeProdutos())) return;
  // saindo de Configurações: a área do proprietário fecha sozinha
  if (telaAtual === "configuracoes" && nome !== "configuracoes") window.loja.sair().catch(() => {});

  telaAtual = nome;
  document.body.dataset.tela = nome;
  document.querySelectorAll(".nav button").forEach((botao) => {
    botao.classList.toggle("ativa", botao.dataset.tela === nome);
  });
  document.querySelector(".conteudo").scrollTo(0, 0);
  const falhar = (erro) => aviso(erroDoPrograma(erro), true);
  if (nome === "consulta" && TEM_TECLADO) buscaConsulta.focar();
  if (nome === "televendas") abrirTelaTelevendas();
  if (nome === "produtos") abrirTelaProdutos();
  if (nome === "historico") carregarHistorico().catch(falhar);
  if (nome === "configuracoes") abrirTelaConfiguracoes().catch(falhar);
}

// ---------- barra lateral recolhível (o programa lembra a escolha) ----------

function recolherBarra(recolhida) {
  document.body.classList.toggle("barra-recolhida", recolhida);
  const botao = document.getElementById("botao-recolher");
  botao.title = recolhida ? "Abrir a barra lateral (Ctrl+B)" : "Recolher a barra lateral (Ctrl+B)";
  botao.setAttribute("aria-label", botao.title);
  try { localStorage.setItem("barra-recolhida", recolhida ? "1" : ""); } catch { /* tudo bem */ }
}

function alternarBarra() {
  recolherBarra(!document.body.classList.contains("barra-recolhida"));
}

// ---------- ligações ----------

buscaConsulta = criarBusca(
  document.getElementById("campo-busca"),
  document.getElementById("sugestoes-busca"),
  abrirProduto,
);

document.querySelectorAll(".nav button").forEach((botao) => {
  botao.addEventListener("click", () => mostrarTela(botao.dataset.tela));
});
document.getElementById("botao-recolher").addEventListener("click", alternarBarra);
document.getElementById("operador").addEventListener("click", clicarOperador);
document.getElementById("botao-gerar").addEventListener("click", gerarOrcamento);
document.getElementById("botao-limpar").addEventListener("click", limparOrcamento);
document.getElementById("estado-catalogo").addEventListener("click", conferirAgora);
document.getElementById("botao-novo-produto").addEventListener("click", () => abrirEditorProduto(null));
document.getElementById("botao-lista").addEventListener("click", () => abrirLista(null));
document.getElementById("botao-novo-pedido").addEventListener("click", pedirParaLimparTelevenda);
document.getElementById("botao-pedidos-robo").addEventListener("click", () => abrirPedidosDoRobo().catch((erro) => aviso(erroDoPrograma(erro), true)));
document.getElementById("filtro-pedidos").addEventListener("change", () => carregarPedidosDoDia().catch(() => {}));
document.getElementById("botao-apagar-selecionados").addEventListener("click", () => apagarDoHistorico([...historicoMarcados]));
document.getElementById("botao-apagar-historico").addEventListener("click", () => apagarDoHistorico("todos"));
document.getElementById("marcar-todos").addEventListener("change", (e) => marcarTodosDoHistorico(e.target.checked));
document.getElementById("botao-faixa-atualizar").addEventListener("click", () => window.loja.instalarAtualizacao());
["filtro-produtos", "filtro-categoria", "filtro-inativos"].forEach((id) => {
  document.getElementById(id).addEventListener("input", filtrarProdutos);
});

document.addEventListener("keydown", (evento) => {
  if (document.querySelector("dialog[open]")) return;   // janela aberta: atalhos desligados
  const tecla = evento.key.toLowerCase();
  // Ctrl+B = recolher/abrir a barra lateral
  if (tecla === "b" && evento.ctrlKey) {
    evento.preventDefault();
    alternarBarra();
    return;
  }
  // Ctrl+L = colar lista (no televendas vai para o pedido; no resto, para o orçamento)
  if (tecla === "l" && evento.ctrlKey) {
    evento.preventDefault();
    abrirLista(telaAtual === "televendas" ? adicionarItensDaLista : null);
    return;
  }
  const digitando = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName);
  const atalhoBusca = (evento.key === "/" && !digitando) || (tecla === "k" && (evento.ctrlKey || evento.metaKey));
  if (atalhoBusca) {
    evento.preventDefault();
    if (telaAtual === "televendas") { buscaTelevendas.focar(); return; }
    if (telaAtual !== "consulta") mostrarTela("consulta");
    buscaConsulta.focar();
  }
});

// Fechar o programa com alterações de produtos não salvas: o programa pergunta (main.js).
window.addEventListener("beforeunload", (evento) => {
  if (temPendentes()) evento.returnValue = false;
});

// O programa avisa toda vez que confere o GitHub (e manda o catálogo novo quando os preços mudaram).
window.loja.aoMudarCatalogo(({ estado, dados }) => {
  if (dados) {
    const antes = catalogoBruto !== null;
    usarCatalogo(dados);
    if (antes) aviso("Produtos e preços atualizados pelo GitHub.");
    if (telaAtual === "televendas") desenharItensTelevenda();
  }
  mostrarEstado(estado);
});
window.loja.aoMudarAtualizacao(aoMudarAtualizacao);

(async () => {
  let recolhida = false;
  try { recolhida = localStorage.getItem("barra-recolhida") === "1"; } catch { /* tudo bem */ }
  recolherBarra(recolhida);
  mostrarInicioConsulta();
  desenharOrcamento();
  guardarTelevenda();
  if (TEM_TECLADO) buscaConsulta.focar();
  try {
    const [preferencias, atualizacao, atual] = await Promise.all([
      window.loja.obterPreferencias(), window.loja.estadoAtualizacao(), window.loja.operadorAtual(),
    ]);
    preferenciasTela = { impressoraCupom: preferencias.impressoraCupom, imprimirAoGerar: preferencias.imprimirAoGerar };
    document.getElementById("marca-loja").textContent = preferencias.nomeLoja;
    document.getElementById("versao-programa").textContent = `Versão ${preferencias.versaoPrograma}`;
    mostrarOperador(atual);
    aoMudarAtualizacao(atualizacao);
    await carregarCatalogo();
  } catch (erro) {
    aviso(erroDoPrograma(erro), true);
  }
})();
