"use strict";

// Liga tudo: navegação entre as abas, barra lateral recolhível, atalhos de teclado,
// avisos que chegam do programa (catálogo novo, versão nova) e o carregamento inicial.
// Depois dele só vem o chatbot.js.

let telaAtual = "inicio";
const TIPOS_DE_VENDA = ["consulta", "televendas", "chatbot", "meus"];      // tudo dentro da aba Vendas
let ultimaVenda = "consulta";      // a aba Vendas volta para onde estava

// Balcão <-> Entrega: os produtos, o atendente e o cliente vão junto, se do outro lado não houver nada.
async function mudarTipoDeVenda(nome) {
  if (nome === telaAtual) return;
  if (corrigindo || televenda.corrigindo) { /* a correção não muda de tipo */ }
  else if (nome === "televendas" && telaAtual === "consulta" && carrinho.length && !televenda.itens.length) levarParaEntrega();
  else if (nome === "consulta" && telaAtual === "televendas" && televenda.itens.length && !carrinho.length && !televenda.roboId) levarParaBalcao();
  await mostrarTela(nome);
}

async function mostrarTela(nome) {
  if (nome === telaAtual && document.body.dataset.tela === nome) return;
  // saindo de Produtos com alterações não salvas: avisa
  if (telaAtual === "produtos" && nome !== "produtos" && !(await podeSairDeProdutos())) return;
  // saindo de Configurações: a área do proprietário fecha sozinha
  if (telaAtual === "configuracoes" && nome !== "configuracoes") window.loja.sair().catch(() => {});

  if (nome === "inicio") await voltarAoInicio();
  telaAtual = nome;
  document.body.dataset.tela = nome;
  mostrarQuemEsta();
  document.querySelectorAll(".nav button").forEach((botao) => {
    botao.classList.toggle("ativa", botao.dataset.tela === (nome === "consulta" && document.body.dataset.direta ? "caixa" : TIPOS_DE_VENDA.includes(nome) ? "consulta" : nome));
  });
  if (NO_TELEFONE) document.querySelector(".nav .ativa")?.scrollIntoView({ inline: "nearest", block: "nearest" });
  document.querySelectorAll("[data-venda]").forEach((botao) => botao.setAttribute("aria-pressed", String(botao.dataset.venda === nome)));
  if (TIPOS_DE_VENDA.includes(nome)) ultimaVenda = nome;
  document.querySelector(".conteudo").scrollTo(0, 0);
  const falhar = (erro) => aviso(erroDoPrograma(erro), true);
  if (nome === "consulta" && TEM_TECLADO) buscaConsulta.focar();
  informarAreaChatbot();
  if (nome === "televendas") abrirTelaTelevendas();
  if (nome === "meus") abrirMeusOrcamentos().catch(falhar);
  if (nome === "caixa" || nome === "galpao") abrirTelaCaixa();
  if (nome === "produtos") abrirTelaProdutos();
  if (nome === "estoque") abrirEstoque().catch(falhar);
  if (nome === "chatbot") abrirPainelNoTelefone().catch(falhar);
  if (nome === "relatorio") abrirAreaDoDono().catch(falhar);
  if (nome === "historico") carregarHistorico().catch(falhar);
  if (nome === "configuracoes") abrirTelaConfiguracoes().catch(falhar);
}

// clicou em Início sem querer: pergunta antes
function confirmarVolta() {
  const guardado = carrinho.length || televenda.itens.length ? " O que você já colocou no pedido também fica guardado." : "";
  return confirmarAcao({ titulo: "Voltar ao início?", descricao: `${pessoa ? "Você continua dentro, sem digitar a senha de novo." : "Você sai desta tela."}${guardado}`, botao: "Voltar ao início" });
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
  (produto) => escolherProduto(produto, document.getElementById("campo-busca").value),
);

document.querySelectorAll(".nav button").forEach((botao) => {
  botao.addEventListener("click", async () => {
    if (botao.dataset.tela === "inicio" && !(await confirmarVolta())) return;
    mostrarTela(botao.dataset.tela === "consulta" && abre("televendas") ? ultimaVenda : botao.dataset.tela);
  });
});
document.querySelectorAll("[data-venda]").forEach((botao) => botao.addEventListener("click", () => mudarTipoDeVenda(botao.dataset.venda).catch((erro) => aviso(erroDoPrograma(erro), true))));
document.getElementById("botao-recolher").addEventListener("click", alternarBarra);
document.getElementById("botao-gerar").addEventListener("click", () => gerarOrcamento(false));
document.getElementById("botao-galpao").addEventListener("click", () => gerarOrcamento(true));
document.getElementById("botao-receber-ja").addEventListener("click", () => gerarOrcamento(false, true));
document.querySelectorAll("[data-abrir]").forEach((botao) => botao.addEventListener("click", () => abrirPeloInicio(botao.dataset.abrir)));
document.getElementById("ver-orcamento").addEventListener("click", () => document.querySelector(".painel-orcamento").scrollIntoView({ behavior: "smooth" }));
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
  if (document.querySelector("dialog[open]") || telaAtual === "inicio") return;   // janela aberta: atalhos desligados
  const tecla = evento.key.toLowerCase();
  // Ctrl+B = recolher/abrir a barra lateral
  if (tecla === "b" && evento.ctrlKey) {
    evento.preventDefault();
    alternarBarra();
    return;
  }
  // Ctrl+L = colar lista (no televendas vai para o pedido; no resto, para o orçamento)
  if (tecla === "l" && evento.ctrlKey && (abre("consulta") || telaAtual === "consulta")) {
    evento.preventDefault();
    abrirLista(telaAtual === "televendas" ? adicionarItensDaLista : null);
    return;
  }
  const digitando = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName);
  const atalhoBusca = (evento.key === "/" && !digitando) || (tecla === "k" && (evento.ctrlKey || evento.metaKey));
  if (atalhoBusca) {
    evento.preventDefault();
    if (telaAtual === "televendas") { buscaTelevendas.focar(); return; }
    if (telaAtual === "caixa") { document.getElementById("caixa-busca").focus(); return; }
    if (!abre("consulta") && telaAtual !== "consulta") return;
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
  // os arquivos que vêm depois deste (chatbot.js) precisam estar prontos antes de abrir a aba do cargo
  const carregou = new Promise((ok) => { document.addEventListener("DOMContentLoaded", ok, { once: true }); });
  try {
    await carregou;
    const [preferencias, atualizacao] = await Promise.all([
      window.loja.obterPreferencias(), window.loja.estadoAtualizacao(),
    ]);
    preferenciasTela = { impressoraCupom: preferencias.impressoraCupom, imprimirAoGerar: preferencias.imprimirAoGerar };
    document.getElementById("marca-loja").textContent = preferencias.nomeLoja;
    document.getElementById("versao-programa").textContent = preferencias.versaoPrograma ? `Versão ${preferencias.versaoPrograma}` : "";
    // no telefone, recarregar a página não tira a pessoa
    if (window.loja.telefone) { await voltarAoInicio(); mostrarMenu(); } else await sairDaPessoa();
    aoMudarAtualizacao(atualizacao);
    await carregarCatalogo();
  } catch (erro) {
    aviso(erroDoPrograma(erro), true);
  }
})();
