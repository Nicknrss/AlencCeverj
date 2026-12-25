// Leitor de lista: transforma uma lista colada (uma coisa por linha) em itens de orçamento.
//
//   "2 fardos coca 2l"     → 2 × Coca-Cola 2L, fardo
//   "heineken lata x3"     → 3 × Heineken lata, embalagem padrão
//   "10 un skol 269"       → 10 × Skol 269ml, unidade
//   "0053" ou um EAN       → o produto daquele código
//
// Para cada linha, acha os produtos mais parecidos e diz se tem certeza ("ok"), se precisa
// conferir (empate), se achou só parte ("parcial") ou se não achou nada. Quem decide é a pessoa,
// na tela de conferência (lista.js). Funciona no programa (window.LeitorLista) e nos testes (require).

(function (exportar) {
  "use strict";

  const NUMEROS = {
    um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
    onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17,
    dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, cem: 100,
  };
  const EMBALAGEM = new Set(["fardo", "fardos", "fd", "fds", "cx", "cxs", "caixa", "caixas", "pack", "packs", "pct", "pcts",
    "pacote", "pacotes", "display", "displays", "engradado", "engradados", "fardinho", "fardinhos"]);
  const UNIDADE = new Set(["un", "und", "unds", "unid", "unids", "unidade", "unidades", "avulsa", "avulsas", "avulso", "avulsos"]);
  const COMERCIO = new Set(["comercio", "atacado"]);
  const LIGACAO = new Set(["de", "do", "da", "dos", "das", "com", "e", "a", "o", "x", "-"]);
  // jeitos diferentes de escrever a mesma coisa
  const SINONIMOS = { lt: "l", lts: "l", litro: "l", litros: "l", refri: "refrigerante", refris: "refrigerante", latinha: "lata", latinhas: "lata", latao: "473ml", ln: "long", longneck: "long" };

  function normalizarTexto(texto) {
    return String(texto || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }

  // "2 l" → "2l", "350 ml" → "350ml", "2litros" → "2l"; separa "2x" / "x2" / "2cx" do resto
  function palavras(texto) {
    let t = normalizarTexto(texto)
      .replace(/['’]/g, "")                       // Grant's = grants
      .replace(/[(),;:!?"*•·]/g, " ")
      .replace(/(\d)\s*(litros?|lts?|l)\b/g, "$1l")
      .replace(/(\d)\s*ml\b/g, "$1ml")
      .replace(/(\d+(?:[.,]\d+)?)\s*(kg|g)\b/g, "$1$2");
    t = t.replace(/\b(\d+)(x)\b/g, "$1 x").replace(/\bx(\d+)\b/g, "x $1")
      .replace(/\b(\d+)(cx|fd|fds|un|und|unid|pct|pcts)\b/g, "$1 $2");
    return t.split(/\s+/).filter(Boolean).map((p) => SINONIMOS[p] || p);
  }

  function separarLinhas(texto) {
    return String(texto || "")
      .split(/\r?\n|;/)
      .map((linha) => linha.replace(/^[\s\-–—•*·>]+/, "").replace(/^\d+[).]\s+(?=\d)/, "").trim())
      .filter(Boolean);
  }

  // Uma linha → { original, quantidade, embalagem: "EMBALAGEM"|"UNIDADE"|null, comercio, termo }
  function lerLinha(original) {
    const lista = palavras(original);
    let quantidade = null;
    let embalagem = null;
    let comercio = false;
    const resto = [];

    // quantidade no começo: "2", "dois", "meia duzia", "uma duzia"
    if (lista[0] === "meia" && lista[1] === "duzia") { quantidade = 6; lista.splice(0, 2); }
    else if ((lista[0] === "uma" || lista[0] === "1") && lista[1] === "duzia") { quantidade = 12; lista.splice(0, 2); }
    else if (/^\d{1,4}$/.test(lista[0] || "") && lista.length > 1) { quantidade = Number(lista.shift()); }
    else if (NUMEROS[lista[0]] && lista.length > 1) { quantidade = NUMEROS[lista.shift()]; }

    // quantidade no fim com "x": "coca 2l x 3"
    if (quantidade === null && lista.length >= 3 && lista[lista.length - 2] === "x" && /^\d{1,4}$/.test(lista[lista.length - 1])) {
      quantidade = Number(lista.pop());
      lista.pop();
    }

    let tipoDito = null;
    for (const p of lista) {
      if (EMBALAGEM.has(p)) { embalagem = "EMBALAGEM"; tipoDito = TIPO_DITO[p] || null; }
      else if (UNIDADE.has(p)) embalagem = "UNIDADE";
      else if (COMERCIO.has(p)) comercio = true;
      else resto.push(p);
    }
    while (resto.length && LIGACAO.has(resto[0])) resto.shift();
    const termo = resto.filter((p, i) => !(LIGACAO.has(p) && (i === resto.length - 1))).join(" ");
    return { original, quantidade: quantidade || 1, quantidadeDita: quantidade !== null, embalagem, tipoDito, comercio, termo };
  }

  // ---------- achar o produto ----------

  function palavrasDoProduto(produto) {
    if (!produto._palavras) {
      produto._palavras = palavras(`${produto.nome} ${produto.marca || ""} ${produto.volume || ""}`);
      produto._categoria = palavras(produto.categoria || "");
    }
    return produto._palavras;
  }

  // quanto uma palavra digitada combina com uma palavra do produto (0 = nada)
  function combina(digitada, doProduto) {
    if (digitada === doProduto) return 3;
    const numA = digitada.match(/^\d+/);
    const numB = doProduto.match(/^\d+/);
    if (numA || numB) {
      // números: "269" combina com "269ml"; "2" NÃO combina com "250ml"; número com palavra nunca
      return numA && numB && numA[0] === numB[0] ? 2.5 : 0;
    }
    if (digitada.length >= 2 && doProduto.startsWith(digitada)) return 2;            // "hein" → "heineken"
    if (doProduto.length >= 3 && digitada.startsWith(doProduto)) return 1.5;        // "heinekens" → "heineken"
    if (digitada.length >= 4 && doProduto.includes(digitada)) return 1;
    return 0;
  }

  // Peso de cada palavra: palavra que aparece em muitos produtos ("lata", "2l", "cerveja") vale pouco;
  // palavra rara ("heineken", "sangue") vale muito. Calculado uma vez por catálogo.
  const pesosPorCatalogo = new WeakMap();
  function pesosDo(catalogo) {
    if (!pesosPorCatalogo.has(catalogo)) {
      const contagem = new Map();
      for (const produto of catalogo) {
        for (const p of new Set(palavrasDoProduto(produto))) contagem.set(p, (contagem.get(p) || 0) + 1);
      }
      pesosPorCatalogo.set(catalogo, { contagem, total: catalogo.length });
    }
    const { contagem, total } = pesosPorCatalogo.get(catalogo);
    return (palavra) => {
      // palavra digitada pode ser só o começo ("hein"): usa a palavra do catálogo mais comum que começa com ela
      let vezes = contagem.get(palavra) || 0;
      if (!vezes && palavra.length >= 2 && !/^\d/.test(palavra)) {
        for (const [p, n] of contagem) if (p.startsWith(palavra)) vezes = Math.max(vezes, n);
      }
      return 1 + Math.log((total + 1) / (vezes + 1));
    };
  }

  // tipo de embalagem que a pessoa escreveu ("fd" → fardo) — para separar pack de fardo do mesmo produto
  const TIPO_DITO = { fardo: "fardo", fardos: "fardo", fd: "fardo", fds: "fardo", fardinho: "fardo", fardinhos: "fardo",
    cx: "caixa", cxs: "caixa", caixa: "caixa", caixas: "caixa", pack: "pack", packs: "pack",
    pct: "pacote", pcts: "pacote", pacote: "pacote", pacotes: "pacote", display: "display", displays: "display" };

  function pontuar(produto, buscadas, peso, tipoDito) {
    const doProduto = palavrasDoProduto(produto);
    let soma = 0;
    let maximo = 0;
    let achadas = 0;
    for (const buscada of buscadas) {
      let melhor = 0;
      for (const p of doProduto) melhor = Math.max(melhor, combina(buscada, p));
      if (melhor === 0) for (const p of produto._categoria) melhor = Math.max(melhor, combina(buscada, p) * 0.5);
      if (melhor > 0) achadas += 1;
      soma += melhor * peso(buscada);
      maximo += 3 * peso(buscada);
    }
    if (achadas === 0) return null;
    // produto com palavras a mais fica um pouco atrás ("coca 600" prefere "Coca-Cola 600" a "Coca-Cola 600 Zero")
    const sobra = Math.max(0, doProduto.length - buscadas.length);
    let nota = soma / maximo - sobra * 0.01;
    // escreveu "fardo" e este produto é vendido em fardo: vem na frente do pack de mesmo nome
    // (na tela o tipo fica em tipo_embalagem; no JSON, em embalagem.tipo)
    const tipo = produto.embalagem ? produto.embalagem.tipo : (produto.so_unidade ? "" : produto.tipo_embalagem);
    if (tipoDito && tipo && normalizarTexto(tipo).startsWith(tipoDito)) nota += 0.02;
    return { nota, completo: achadas === buscadas.length };
  }

  function buscar(catalogo, termo, limite = 8, tipoDito = null) {
    const t = String(termo || "").trim();
    if (!t) return [];
    // código do produto ou código de barras exato
    const porCodigo = catalogo.find((p) => p.codigo === t || (p.codigo_barras && (p.codigo_barras === t || (p.outros_codigos || []).includes(t))));
    if (porCodigo) return [{ produto: porCodigo, nota: 2, completo: true }];
    // "de", "com", "e"... não ajudam a achar o produto ("pão de queijo" ≠ "Bucha de Tela")
    const todas = palavras(t);
    const buscadas = todas.filter((p) => !LIGACAO.has(p)).length ? todas.filter((p) => !LIGACAO.has(p)) : todas;
    const peso = pesosDo(catalogo);
    const achados = [];
    for (const produto of catalogo) {
      const ponto = pontuar(produto, buscadas, peso, tipoDito);
      if (ponto) achados.push({ produto, ...ponto });
    }
    achados.sort((a, b) => (b.completo - a.completo) || (b.nota - a.nota) || a.produto.codigo.localeCompare(b.produto.codigo));
    return achados.slice(0, limite);
  }

  // ---------- modalidade (fardo, unidade, comércio) ----------

  function temPreco(produto, modalidade) {
    const preco = produto.precos.find((p) => p.modalidade === modalidade);
    return Boolean(preco && preco.valor_centavos !== null && !preco.oculto);
  }

  function escolherModalidade(produto, { embalagem, comercio }, padrao = "EMBALAGEM") {
    const tipo = produto.so_unidade ? "UNIDADE" : (embalagem || padrao);
    const preferidas = tipo === "EMBALAGEM"
      ? (comercio ? ["EMBALAGEM_COMERCIO", "EMBALAGEM_NORMAL"] : ["EMBALAGEM_NORMAL", "EMBALAGEM_COMERCIO"])
      : (comercio ? ["UNIDADE_COMERCIO", "UNIDADE_NORMAL"] : ["UNIDADE_NORMAL", "UNIDADE_COMERCIO"]);
    const todas = [...preferidas, "EMBALAGEM_NORMAL", "UNIDADE_NORMAL", "EMBALAGEM_COMERCIO", "UNIDADE_COMERCIO"];
    return todas.find((m) => temPreco(produto, m)) || null;
  }

  // ---------- a lista inteira ----------

  function interpretar(texto, catalogo, { embalagemPadrao = "EMBALAGEM", comercio = false } = {}) {
    return separarLinhas(texto).map((linha) => {
      const lido = lerLinha(linha);
      const candidatos = buscar(catalogo, lido.termo, 8, lido.tipoDito);
      const [primeiro, segundo] = candidatos;
      let situacao = "nao-achou";
      if (primeiro && primeiro.completo) {
        const empate = segundo && segundo.completo && segundo.nota >= primeiro.nota - 0.001;
        situacao = empate ? "conferir" : "ok";
      } else if (primeiro) {
        situacao = "parcial";
      }
      const produto = primeiro ? primeiro.produto : null;
      const pedido = { embalagem: lido.embalagem, comercio: lido.comercio || comercio };
      return {
        ...lido,
        candidatos: candidatos.map((c) => c.produto),
        produto,
        modalidade: produto ? escolherModalidade(produto, pedido, embalagemPadrao) : null,
        pedido,
        situacao,
      };
    });
  }

  Object.assign(exportar, { normalizarTexto, palavras, separarLinhas, lerLinha, buscar, escolherModalidade, interpretar, temPreco });
})(typeof module !== "undefined" && module.exports ? module.exports : (window.LeitorLista = {}));
