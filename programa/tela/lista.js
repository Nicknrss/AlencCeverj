"use strict";

// Orçamento por lista: cola a lista do cliente (uma coisa por linha), o programa acha os produtos
// (lista-leitor.js) e mostra uma tabela para conferir: dá para trocar o produto, a quantidade e a
// modalidade de cada linha antes de jogar tudo no orçamento.

let textoDaLista = "";
let opcoesDaLista = { embalagemPadrao: "EMBALAGEM", comercio: false };

const SITUACOES_LISTA = {
  ok: ["ok", "Certo"],
  conferir: ["alerta", "Confira"],
  parcial: ["alerta", "Confira"],
  "nao-achou": ["perigo", "Não achei"],
  escolhido: ["ok", "Escolhido"],
};

// ---------- passo 1: colar a lista ----------

// destino: função que recebe os itens conferidos (Televendas). Sem destino = orçamento do balcão.
let destinoDaLista = null;

function abrirLista(destino) {
  if (destino !== undefined) destinoDaLista = typeof destino === "function" ? destino : null;
  if (catalogo.length === 0) {
    aviso("O catálogo ainda não carregou.", true);
    return;
  }
  const campo = el("textarea", {
    class: "campo campo-lista", rows: 14, value: textoDaLista, spellcheck: false,
    placeholder: "Cole ou digite a lista, uma coisa por linha. Exemplos:\n\n2 fardos coca 2l\nheineken lata x3\n10 un skol 269\n1 cx brahma\n0053  (código do produto)\n7891234567890  (código de barras)",
  });
  // Ctrl+Enter = ler a lista
  campo.addEventListener("keydown", (evento) => {
    if (evento.key === "Enter" && evento.ctrlKey) {
      evento.preventDefault();
      campo.closest("form").requestSubmit();
    }
  });

  abrirModal({
    titulo: "Orçamento por lista",
    descricao: "Cole a lista do cliente. Depois você confere cada linha antes de mandar para o orçamento.",
    larga: true,
    corpo: el("div", { class: "formulario" },
      rotulo("Lista", campo, { dica: "Quantidade no começo (2, dois, uma dúzia…) ou no fim (x3). Fardo/cx/pack ou un/unidade. Ctrl+Enter lê a lista." }),
      el("div", { class: "grade" },
        el("div", { class: "rotulo c4" }, el("span", {}, "Quando a linha não diz fardo/caixa ou unidade, usar"),
          segmentado([{ valor: "EMBALAGEM", texto: "Fardo / caixa" }, { valor: "UNIDADE", texto: "Unidade" }],
            opcoesDaLista.embalagemPadrao, (v) => { opcoesDaLista.embalagemPadrao = v; })),
        el("div", { class: "c2 rotulo" }, el("span", {}, "Preço"),
          el("label", { class: "interruptor" },
            el("input", { type: "checkbox", checked: opcoesDaLista.comercio, onchange: (e) => { opcoesDaLista.comercio = e.target.checked; } }),
            "Cliente comércio")))),
    acoes: [
      { texto: "Cancelar" },
      {
        texto: "Ler lista", principal: true,
        aoClicar: async (modal) => {
          textoDaLista = campo.value;
          const linhas = LeitorLista.interpretar(textoDaLista, catalogo, opcoesDaLista);
          if (linhas.length === 0) throw new Error("A lista está vazia.");
          modal.fechar();
          conferirLista(linhas);
        },
      },
    ],
  });
  campo.focus();
  campo.setSelectionRange(campo.value.length, campo.value.length);
}

// ---------- passo 2: conferir e mandar para o orçamento ----------

function precoDaLinha(linha) {
  if (!linha.produto || !linha.modalidade) return null;
  return precoDe(linha.produto, linha.modalidade);
}

function conferirLista(linhas) {
  const corpoTabela = el("tbody");
  const resumo = el("div", { class: "lista-resumo" });
  let modal;

  function desenhar() {
    substituir(corpoTabela, linhas.map(linhaDaConferencia));
    const validas = linhas.filter((l) => precoDaLinha(l) && l.quantidade > 0);
    const total = validas.reduce((s, l) => s + precoDaLinha(l).valor_centavos * l.quantidade, 0);
    const faltam = linhas.length - validas.length;
    const conferir = linhas.filter((l) => l.situacao === "conferir" || l.situacao === "parcial").length;
    substituir(resumo,
      el("span", {}, `${plural(validas.length, "item pronto", "itens prontos")}`),
      conferir ? el("span", { class: "etiqueta alerta" }, `${conferir} para conferir`) : null,
      faltam ? el("span", { class: "etiqueta perigo" }, `${faltam} sem produto (fica de fora)`) : null,
      el("strong", {}, formatarReais(total)));
    const botao = modal && modal.dialogo.querySelector(".modal-rodape button[type=submit]");
    if (botao) botao.textContent = `Adicionar ${plural(validas.length, "item", "itens")} ao orçamento`;
  }

  function linhaDaConferencia(linha, indice) {
    const [cor, texto] = SITUACOES_LISTA[linha.situacao];

    // quantidade
    const qtd = el("input", { class: "campo campo-qtd", type: "text", inputMode: "numeric", value: linha.quantidade });
    qtd.addEventListener("input", () => {
      qtd.value = qtd.value.replace(/\D/g, "").slice(0, 5);
      linha.quantidade = Number(qtd.value || 0);
      desenhar();
      const mesmo = corpoTabela.querySelectorAll(".campo-qtd")[indice];
      mesmo.focus();
      mesmo.setSelectionRange(mesmo.value.length, mesmo.value.length);
    });

    // produto: os mais parecidos + "procurar outro"
    const produtoSelect = el("select", { class: "campo" },
      linha.produto ? null : el("option", { value: "" }, "— escolha o produto —"),
      linha.candidatos.map((p) => el("option", { value: p.codigo, selected: linha.produto && p.codigo === linha.produto.codigo },
        `${p.codigo} · ${p.nome} · ${p.so_unidade ? "só unidade" : `${p.tipo_embalagem} c/ ${p.quantidade_embalagem}`}`)),
      el("option", { value: "__procurar" }, "🔍 Procurar outro produto…"));
    produtoSelect.addEventListener("change", () => {
      if (produtoSelect.value === "__procurar") {
        procurarProduto(linha.pedido && linha.termo, (produto) => {
          if (!linha.candidatos.includes(produto)) linha.candidatos.unshift(produto);
          escolherProduto(linha, produto);
        });
        desenhar();
        return;
      }
      escolherProduto(linha, linha.candidatos.find((p) => p.codigo === produtoSelect.value));
    });

    // modalidade: só as que o produto vende
    const modalidades = linha.produto
      ? linha.produto.precos.filter((p) => !p.oculto && p.valor_centavos !== null)
      : [];
    const modalidadeSelect = el("select", { class: "campo", disabled: !linha.produto },
      modalidades.map((p) => el("option", { value: p.modalidade, selected: p.modalidade === linha.modalidade },
        `${p.nome} · ${formatarReais(p.valor_centavos)}`)));
    modalidadeSelect.addEventListener("change", () => { linha.modalidade = modalidadeSelect.value; desenhar(); });

    const preco = precoDaLinha(linha);
    return el("tr", { class: `lista-linha situacao-${linha.situacao}` },
      el("td", { class: "fraco" }, String(indice + 1)),
      el("td", { class: "lista-original", title: linha.original }, linha.original),
      el("td", {}, qtd),
      el("td", { class: "lista-produto" }, produtoSelect),
      el("td", { class: "lista-modalidade" }, modalidadeSelect),
      el("td", { class: "num" }, preco && linha.quantidade ? el("strong", {}, formatarReais(preco.valor_centavos * linha.quantidade)) : el("span", { class: "fraco" }, "—")),
      el("td", {}, el("span", { class: `etiqueta ${cor}` }, texto)),
      el("td", {}, el("button", {
        type: "button", class: "botao-icone perigo", title: "Tirar da lista",
        onclick: () => { linhas.splice(indice, 1); desenhar(); },
      }, icone("lixeira"))),
    );
  }

  function escolherProduto(linha, produto) {
    linha.produto = produto;
    linha.modalidade = LeitorLista.escolherModalidade(produto, linha.pedido, opcoesDaLista.embalagemPadrao);
    linha.situacao = "escolhido";
    desenhar();
  }

  modal = abrirModal({
    titulo: "Conferir a lista",
    descricao: "Troque o que estiver errado. Linhas sem produto ficam de fora.",
    larga: true,
    corpo: el("div", { class: "lista-conferencia" },
      el("div", { class: "tabela-rolagem" },
        el("table", { class: "tabela tabela-lista" },
          el("thead", {}, el("tr", {},
            el("th", {}, "#"), el("th", {}, "Pedido"), el("th", {}, "Qtd"), el("th", {}, "Produto"),
            el("th", {}, "Modalidade"), el("th", { class: "num" }, "Subtotal"), el("th", {}), el("th", {}))),
          corpoTabela)),
      resumo),
    acoes: [
      { texto: "Voltar e editar o texto", aoClicar: (m) => { m.fechar(); abrirLista(); } },   // mantém o destino
      {
        texto: "Adicionar ao orçamento", principal: true,
        aoClicar: async (m) => {
          const validas = linhas.filter((l) => precoDaLinha(l) && l.quantidade > 0);
          if (validas.length === 0) throw new Error("Nenhuma linha tem produto escolhido.");
          if (destinoDaLista) {
            // Televendas: os itens vão para o pedido de entrega
            if (!(await destinoDaLista(validas.map((l) => ({ produto: l.produto, modalidade: l.modalidade, quantidade: l.quantidade }))))) return;     // sem código: a lista continua aberta
          } else {
            if (!(await garantirAtendente())) return;
            for (const l of validas) adicionarAoCarrinho(l.produto, precoDaLinha(l), l.quantidade);
            mostrarTela("consulta");
          }
          m.fechar();
          textoDaLista = "";
          aviso(`${plural(validas.length, "item adicionado", "itens adicionados")} ${destinoDaLista ? "ao pedido" : "ao orçamento"}.`);
        },
      },
    ],
  });
  modal.dialogo.classList.add("muito-larga");
  desenhar();
}

// janelinha para procurar um produto que o leitor não achou
function procurarProduto(termoInicial, aoEscolher) {
  const campo = el("input", { class: "campo", type: "search", value: termoInicial || "", placeholder: "Nome, código, marca ou código de barras" });
  const resultados = el("div", { class: "lista-procura" });
  const desenharResultados = () => {
    const achados = filtrarCatalogo(campo.value).slice(0, 40);
    substituir(resultados, achados.length === 0
      ? el("div", { class: "nada-achado" }, el("p", { class: "fraco" }, campo.value.trim() ? "Nada encontrado." : "Digite para procurar."),
          cadastrarAgora(campo.value, () => { modalProcura.fechar(); produtoNaoCadastrado(campo.value, aoEscolher); }))
      : achados.map((p) => el("button", {
          type: "button", class: "lista-procura-item",
          onclick: () => { aoEscolher(p); modalProcura.fechar(); },
        }, el("span", { class: "fraco" }, p.codigo), el("span", {}, p.nome), el("span", { class: "etiqueta" }, p.categoria))));
  };
  campo.addEventListener("input", desenharResultados);
  const modalProcura = abrirModal({
    titulo: "Procurar produto",
    corpo: el("div", { class: "formulario" }, campo, resultados),
    acoes: [{ texto: "Cancelar" }],
  });
  desenharResultados();
  campo.focus();
}
