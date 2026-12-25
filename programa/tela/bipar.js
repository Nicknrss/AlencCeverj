"use strict";

// Produto que ninguém achou, bipado ou digitado. Bipou: a pessoa põe o código num produto que já existe (outro sabor, mesmo preço)
// ou cadastra um novo a partir de um parecido. Digitou: usa um parecido ou cadastra com o nome digitado.
// Salvar pede a senha de quem pode mexer nos produtos.

const MAXIMO_DE_PARECIDOS = 12;
const REFERENCIAS = 6;

const produtosAtivos = () => (catalogoBruto ? catalogoBruto.produtos.filter((p) => p.ativo) : []);

// Os primeiros números do código são do fabricante: quanto mais iguais, mais parecido.
const NUMEROS_DO_FABRICANTE = 6;
function mesmoFabricante(lido) {
  const iguais = (codigo) => { let n = 0; while (n < lido.length && codigo[n] === lido[n]) n++; return codigo.length === lido.length ? n : 0; };
  return produtosAtivos().map((p) => ({ p, n: Math.max(0, ...codigosDoProduto(p).map(iguais)) }))
    .filter((x) => x.n >= NUMEROS_DO_FABRICANTE).sort((a, b) => b.n - a.n).slice(0, MAXIMO_DE_PARECIDOS).map((x) => x.p);
}

// Referências de preço: a mesma marca primeiro; depois os da mesma categoria com o mesmo tamanho ou o mesmo fardo.
const tamanhoDo = (p) => (normalizar(`${p.volume || ""} ${p.nome}`).match(/\d+(?:[.,]\d+)?\s*(?:ml|l|kg|g)\b/) || [""])[0].replace(/\s/g, "").replace(".", ",");
function parecidosCom(modelo) {
  const familia = (p) => normalizar(p.marca || p.nome.split(" ")[0]);
  const fardo = (p) => (p.embalagem ? p.embalagem.quantidade : 1);
  const tamanho = tamanhoDo(modelo);
  const pontos = (p) => (familia(p) === familia(modelo) ? 4 : 0) + (tamanho && tamanhoDo(p) === tamanho ? 2 : 0) + (fardo(p) === fardo(modelo) ? 1 : 0);
  return produtosAtivos().filter((p) => p.categoria === modelo.categoria).map((p) => ({ p, n: pontos(p) })).filter((x) => x.n)
    .sort((x, y) => y.n - x.n || x.p.nome.localeCompare(y.p.nome, "pt-BR")).slice(0, REFERENCIAS).map((x) => x.p);
}

function resumoDoProduto(p) {
  const preco = (nome, valor) => (valor === null ? "" : `${nome} ${formatarReais(centavosDe(valor))}`);
  const tipo = p.embalagem ? p.embalagem.tipo : "";
  return el("div", {}, el("strong", {}, p.nome),
    el("div", { class: "fraco pequeno" }, [p.volume, p.embalagem ? `${tipo} com ${p.embalagem.quantidade}` : "Só unidade", preco("Unidade", p.precos.unidade), preco(tipo, p.precos.embalagem), preco("Comércio", p.precos.embalagem_comercio)].filter(Boolean).join(" · ")));
}

// Dentro do cadastro novo: os parecidos, com os preços, para ajustar o preço do novo.
function tabelaDeReferencia(modelo, aoCopiar) {
  return el("section", { class: "secao-form" }, el("h3", {}, "Parecidos, para comparar o preço"),
    el("div", { class: "parecidos" }, parecidosCom(modelo).map((p) => el("div", { class: "parecido" }, resumoDoProduto(p),
      el("div", { class: "parecido-acoes" }, el("button", { type: "button", class: "botao-link", onclick: () => aoCopiar(p) }, "Copiar preços"))))));
}

// Salva só esta alteração, com senha. O que estiver pendente em Produtos continua lá.
async function salvarNaHora(alteracao) {
  const resultado = await pedirCredenciais({
    titulo: "Salvar o produto", descricao: "Precisa do código e da senha do proprietário ou do administrativo.", botao: "Salvar",
    confirmar: (credenciais) => window.loja.salvarAlteracoes([{ acao: alteracao.acao, produto: alteracao.produto }], credenciais),
  });
  if (!resultado) return false;
  desfazerAlteracao(alteracao.codigo);
  await carregarCatalogo();
  aviso(`${alteracao.nome} salvo.`);
  return true;
}

// Digitou "vodka estela": as outras vodkas. Quanto mais palavras iguais no nome, mais parecido.
function mesmasPalavras(texto) {
  const palavras = normalizar(texto).split(/\s+/).filter((x) => x.length > 2);
  return produtosAtivos().map((p) => { const chave = normalizar(`${p.nome} ${p.marca || ""} ${p.categoria}`); return { p, n: palavras.filter((x) => chave.includes(x)).length }; })
    .filter((x) => x.n).sort((a, b) => b.n - a.n || a.p.nome.localeCompare(b.p.nome, "pt-BR")).slice(0, MAXIMO_DE_PARECIDOS).map((x) => x.p);
}

const nomeBonito = (texto) => texto.trim().replace(/\s+/g, " ").replace(/(^|\s)\p{Ll}/gu, (l) => l.toUpperCase());
function produtoNaoCadastrado(digitado, aoEscolher) {
  const bipou = eCodigoDeBarras(digitado);
  const lido = bipou ? digitado : "";
  const nome = bipou ? "" : nomeBonito(digitado);
  const inativo = catalogoBruto && catalogoBruto.produtos.find((p) => !p.ativo && (bipou ? temCodigo(p, lido) : normalizar(p.nome).includes(normalizar(nome))));
  if (inativo && bipou) { aviso(`Este código é de ${inativo.nome}, que está inativo.`, true); return; }
  const continuar = (codigo) => { const produto = produtoDaTela(codigo); if (produto) aoEscolher(produto); };
  const lista = el("div", { class: "parecidos" });
  const procura = el("input", { class: "campo", type: "search", autocomplete: "off", placeholder: "Marca ou nome. Ex.: Red Bull" });
  let modal;
  const novo = (modelo) => { modal.fechar(); abrirEditorProduto(null, { modelo, nome, codigoBarras: lido, aoSalvar: continuar }); };
  const usar = async (p) => {
    if (!bipou) { modal.fechar(); continuar(p.codigo); return; }
    const base = (pendenteDe(p.codigo) || {}).produto || p;
    const [principal, ...outros] = [...codigosDoProduto(base), lido];
    if (await salvarNaHora({ acao: "editar", codigo: p.codigo, nome: p.nome, produto: { ...base, codigo_barras: principal, outros_codigos: outros } })) { modal.fechar(); continuar(p.codigo); }
  };
  const desenhar = () => {
    const termo = procura.value.trim();
    const achados = termo ? filtrarCatalogo(termo).slice(0, MAXIMO_DE_PARECIDOS).map((t) => catalogoBruto.produtos.find((p) => p.codigo === t.codigo)) : bipou ? mesmoFabricante(lido) : mesmasPalavras(nome);
    substituir(lista, achados.map((p) => el("div", { class: "parecido" }, resumoDoProduto(p),
      el("div", { class: "parecido-acoes" },
        el("button", { type: "button", class: "botao-link", onclick: comAviso(() => usar(p)) }, "É este"),
        el("button", { type: "button", class: "botao-link", onclick: () => novo(p) }, "Novo parecido")))),
    achados.length ? null : el("p", { class: "fraco" }, termo ? "Nenhum produto encontrado." : "Digite a marca para ver os parecidos."));
  };
  procura.addEventListener("input", desenhar);
  desenhar();
  modal = abrirModal({
    titulo: bipou ? "Código não cadastrado" : "Produto não cadastrado", larga: true,
    descricao: !bipou ? `Não achei "${digitado.trim()}". Veja se é um destes. Se não for, toque em "Cadastrar produto", ou em "Novo parecido" para começar com os preços de outro.` : `O código ${lido} ainda não é de nenhum produto. Se for o mesmo produto e o mesmo preço, escolha "É este". Se for um lançamento, escolha "Novo parecido" e ajuste o nome e o preço.`,
    corpo: el("div", { class: "formulario" }, inativo ? el("p", { class: "mensagem alerta" }, `${inativo.nome} já tem cadastro, mas está inativo. Para vender de novo, ative em Produtos.`) : null, rotulo("Procurar um produto parecido", procura), lista),
    acoes: [{ texto: "Voltar" }, { texto: bipou ? "Cadastrar do zero" : "Cadastrar produto", principal: !bipou, aoClicar: () => novo(null) }],
  });
  if (bipou || TEM_TECLADO) procura.focus();
}

// "Nada encontrado" com o botão de cadastrar, para as listas de busca
const cadastrarAgora = (termo, aoClicar) => (termo.trim().length > 1 ? el("button", { type: "button", class: "botao botao-secundario", onclick: aoClicar }, icone("mais"), "Cadastrar produto") : null);

// ---------- a câmera do telefone como leitor ----------

// Câmera ao vivo só funciona com https; a foto funciona sempre. A leitura é feita no próprio telefone.
let leitorCarregado = null;
function carregarLeitor() {
  leitorCarregado = leitorCarregado || new Promise((ok, falhou) => {
    const script = document.createElement("script");
    script.src = "zxing.js";
    script.onload = ok;
    script.onerror = () => { leitorCarregado = null; falhou(new Error("Não consegui carregar o leitor. Tente de novo.")); };
    document.head.append(script);
  });
  return leitorCarregado;
}

async function lerCodigoDaFoto(arquivo) {
  await carregarLeitor();
  const Z = window.ZXing;
  const foto = await createImageBitmap(arquivo);
  const leitor = new Z.MultiFormatReader();
  leitor.setHints(new Map([[Z.DecodeHintType.TRY_HARDER, true], [Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.ITF]]]));
  const tela = document.createElement("canvas");
  for (const lado of [1600, 1000, 640]) {
    const escala = Math.min(1, lado / Math.max(foto.width, foto.height));
    tela.width = Math.round(foto.width * escala);
    tela.height = Math.round(foto.height * escala);
    tela.getContext("2d", { willReadFrequently: true }).drawImage(foto, 0, 0, tela.width, tela.height);
    try {
      const codigo = leitor.decodeWithState(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(tela)))).getText();
      if (eCodigoDeBarras(codigo)) return codigo;
    } catch { /* tenta em outro tamanho */ }
  }
  throw new Error("Não consegui ler o código. Chegue mais perto, com luz, e tente de novo.");
}

function botaoLerCodigo(aoLer) {
  if (!NO_TELEFONE) return null;
  const foto = el("input", { type: "file", accept: "image/*", "aria-label": "Ler o código de barras com a câmera" });
  foto.setAttribute("capture", "environment");
  foto.addEventListener("change", async () => {
    const [arquivo] = foto.files;
    foto.value = "";
    if (!arquivo) return;
    aviso("Lendo o código…");
    try { aoLer(await lerCodigoDaFoto(arquivo)); } catch (erro) { aviso(erroDoPrograma(erro), true); }
  });
  return el("label", { class: "ler-codigo", title: "Ler o código de barras com a câmera" }, icone("barras"), foto);
}
