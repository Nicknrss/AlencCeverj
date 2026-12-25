// Transforma o que o cliente escreveu (ou falou) em algo que o robô entende:
//   { intencao, itens: [{ acao, opcoes: [códigos], certo, quantidade, embalagem, original }], naoAchei, consultas, resposta }
//
// Tudo aqui é regra escrita, rodando no próprio computador: nenhuma mensagem sai daqui para serviço de fora.
// certo = false: dúvida: o robô pergunta ao cliente qual é.
"use strict";

const LeitorLista = require("./leitor-lista.js");
const { acharEndereco } = require("./endereco.js");

const MAXIMO = 10000;
const NUMERO = "(?:\\d+|uma?|dois|duas|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|quinze|vinte|trinta|quarenta|cinquenta|meia)";
const POR_EXTENSO = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6 };

// Jeitos errados e muito comuns de escrever (ou de o áudio ser transcrito) as palavras do pedido: arruma antes de ler.
// Nome de produto não entra aqui: para ele vale o som da palavra (corrigir), que olha o catálogo da loja.
const ERRADAS = {
  fardo: "fado fardu fardi fadu farda fardro", fardos: "fados fardus fadus fardes", caixa: "caxa cacha caicha caxia caixia caxinha", caixas: "caxas cachas caichas caxias caixias", pacote: "pacoti pacoty", unidade: "unidadi unidadis unidadee",
  latinha: "latinia latina", garrafa: "garafa garrafia", tres: "treis treiz trez", duas: "duaz", cinco: "sinco cinko sinko", seis: "ceis seiz", sete: "ceti seti", quatro: "cuatro quatru quato catro", doze: "dosi dozi", duzia: "duza dusia dusa",
  cerveja: "serveja cerveija cervega ceveja serveija", refrigerante: "refrigerente refrigeranti rifrigerante refrijerante refrigerant", agua: "augua agoa", gelo: "jelo", carvao: "cavao carvaum", litro: "litru litu", litros: "litrus litus",
  quero: "quelo queru qero kero", coloca: "culoca", entrega: "intrega entlega", entregar: "intregar", retirar: "ritirar", dinheiro: "dinhero dineiro", cartao: "cartaum catao", pix: "piquis pixe piks",
  sprite: "sprait ispraite espraite", guarana: "garana guaranar quarana",
  sim: "cim sin xim", nao: "naum",
};
const CERTAS = new Map(Object.entries(ERRADAS).flatMap(([certa, erradas]) => erradas.split(" ").map((e) => [e, certa])));
const arrumar = (t) => String(t).replace(/[\p{L}]+/gu, (p) => CERTAS.get(LeitorLista.normalizarTexto(p)) || p);

const simples = (t) => LeitorLista.normalizarTexto(arrumar(t)).replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();

const SIM = /^(sim|s|ss|isso|isso mesmo|isso ai|confirmo|confirmado|confirma|confirmar|pode confirmar|pode mandar|pode|pode ser|pode fechar|fechado|fechou|fecha|certo|certinho|ta certo|esta certo|tudo certo|correto|ok|okay|blz|beleza|perfeito|positivo|manda|pode sim)( (sim|isso|obrigad[oa]|por favor|pode mandar|pode confirmar|confirmo|ta certo|certo|valeu))*$/;
const NAO = /^(nao|n|nn|errado|ta errado|esta errado|nao ta certo|nao esta certo)$/;
const CANCELAR = /^((quero|pode|vou) )?cancel(a|ar|e)( (o|meu|esse|tudo))*( pedido| tudo)?$|^(desisto|nao quero mais( nada)?|deixa pra la)$/;
const ATENDENTE = /\b(atendente|humano|falar com (alguem|uma pessoa|o dono|a dona|voces)|pessoa de verdade)\b/;
const SAUDACAO = /^((oi+|ola|opa|e ai|eai|bom dia|boa tarde|boa noite|tudo bem|td bem|tudo bom|como vai|blz|beleza|amigo|amiga|meu|querido|querida|pessoal|gente)\s*)+$/;
const AGRADECE = /^((muito|ok|ta|certo|beleza) )?(obrigad[oa]|valeu|vlw|brigad[oa]|tmj|show|ate mais|tchau)( .{0,20})?$/;
const PERGUNTA = /\?|\b(quanto|qual o preco|preco|valor|tem|vende|voces|horario|que horas|entregam?|aceitam?|fica onde)\b/;
const TIRAR = /\b(tira|tirar|remove|remover|retira|sem)\b/g;
// "troca a coca por guaraná", "muda a coca para 3", "em vez de skol, coloca brahma"
const TROCA = [/\b(?:troca|trocar|muda|mudar|substitui|substituir)\s+(.+?)\s+(?:por|pra|para)\s+(.+)$/, /\b(?:em vez d[aeo]s?|no lugar d[aeo]s?|ao inves d[aeo]s?)\s+(.+?)[\s,]+(?:quero|coloca|bota|manda|poe|me ve)\s+(.+)$/];
const CORRIGE = /\b(na verdade|corrige|corrigindo|so quero|quero so|e so|sao so|muda|mudar)\b/g;

// Perguntas que a loja responde com um texto pronto (Ajustes > Respostas prontas)
const PRONTAS = [
  ["respostaHorario", /\b(horarios?|que horas|abrem?|abert[oa]s?|fecham?|funcionam?)\b/],
  ["respostaEndereco", /\b(onde (fica|ficam|e|voces|vcs)|fica onde|endereco|localizacao)\b/],
  ["respostaEntrega", /\b(entregam?|entregas?|frete|taxa|delivery)\b/],
  ["respostaPagamento", /\b(pix|cartao|cartoes|dinheiro|pagamento|pagar|parcela|parcelam?)\b/],
];

function comando(texto) {
  const t = simples(texto);
  if (!t) return /👍|✅|👌/u.test(texto) ? "confirmar" : null;
  if (CANCELAR.test(t)) return "cancelar";
  if (ATENDENTE.test(t)) return "atendente";
  if (SIM.test(t)) return "confirmar";
  if (NAO.test(t)) return "negar";
  if (AGRADECE.test(t)) return "agradecer";
  if (SAUDACAO.test(t)) return "saudacao";
  return null;
}

// "fardo" ou "unidade" dito numa resposta curta
function lerEmbalagem(texto) {
  const t = simples(texto);
  if (/\b(fardos?|caixas?|cx|fd|packs?|pacotes?|engradados?)\b/.test(t)) return "EMBALAGEM";
  return /\b(unidades?|unid|und|un|avuls[ao]s?|solt[ao]s?|latas?|garrafas?)\b/.test(t) ? "UNIDADE" : null;
}

// "2 fardos", "três", "quero 5 unidades" → { quantidade, embalagem }; null se não for só isso
function lerQuantidade(texto) {
  const m = simples(texto).match(/^(?:quero |so |pode ser |manda |sao )*(\d{1,5}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|doze|quinze|vinte)(?: (fardos?|caixas?|cx|fd|packs?|pacotes?|engradados?|unidades?|unid|und|un|latas?|garrafas?))?$/);
  if (!m) return null;
  const quantidade = Number(m[1]) || { ...POR_EXTENSO, sete: 7, oito: 8, nove: 9, dez: 10, doze: 12, quinze: 15, vinte: 20 }[m[1]];
  return quantidade >= 1 && quantidade <= MAXIMO ? { quantidade, embalagem: lerEmbalagem(m[2] || "") } : null;
}

// O que o cliente já adianta junto da lista: "é só isso", "para retirar", "pago no pix".
// resto = o texto sem essas partes, para não procurar "entrega" no catálogo.
const ADIANTA = [
  ["soIsso", true, /(?:^|[\s,.;])(?:(?:e|eh|é)\s+)?(?:só|so|somente|apenas)\s+(?:isso|isto|esses?|essas?)(?:\s+(?:mesmo|aí|ai|por enquanto|por hoje))?(?=$|[\s,.;!])/i],
  ["soIsso", true, /(?:^|[\s,.;])(?:mais nada|nada mais|(?:e|é)\s+s[óo])(?=\s*[.!]?\s*(?:$|\n))/i],
  ["tipo", "retirada", /(?:^|[\s,.;])(?:(?:é|e|vai ser|vou|quero|para|pra)\s+)*(?:retirar|retirada|buscar|pegar)(?:\s+(?:aí|ai|na loja|no local))?(?=$|[\s,.;!])/i],
  ["tipo", "entrega", /(?:^|[\s,.;])(?:(?:é|e|vai ser|quero|para|pra|com|por|favor|pode)\s+)*(?:entregar|entrega|delivery)(?:\s+(?:em casa|aqui))?(?=$|[\s,.;!])/i],
  ["pagamento", "pix", /(?:^|[\s,.;])(?:(?:vou|quero|pago|pagar|pagamento|é|e|no|em|com|via|por)\s+)*pix(?=$|[\s,.;!])/i],
  ["pagamento", "cartao", /(?:^|[\s,.;])(?:(?:vou|quero|pago|pagar|pagamento|é|e|no|em|com|via|por)\s+)*cart[ãa]o(?:\s+de\s+(?:cr[ée]dito|d[ée]bito))?(?=$|[\s,.;!])/i],
];
// "só isso" e pagamento no fim de um endereço
function separarDoFim(texto) {
  const ditos = {};
  let resto = texto;
  for (const [chave, valor, regra] of ADIANTA) if (chave !== "tipo" && regra.test(resto)) { ditos[chave] = valor; resto = resto.replace(regra, " "); }
  return { ditos, resto: resto.replace(/\s+/g, " ").replace(/[\s,.;]+(?:e|no|o)?$/i, "").trim() };
}

function adiantou(texto) {
  const r = { resto: texto };
  if (/\?/.test(texto)) return r;
  const achado = acharEndereco(texto);
  // o endereço sai primeiro: "pix" e "só isso" podem vir grudados no fim dele
  if (achado) {
    const fim = separarDoFim(achado.endereco);
    r.endereco = fim.resto;
    Object.assign(r, fim.ditos, { tipo: "entrega", resto: achado.resto });
  }
  if (PERGUNTA.test(LeitorLista.normalizarTexto(r.resto))) return r;
  for (const [chave, valor, regra] of ADIANTA) if ((!achado || chave !== "tipo") && regra.test(r.resto)) { r[chave] = valor; r.resto = r.resto.replace(regra, "\n"); }
  r.resto = r.resto.trim();
  return r;
}

// Uma frase falada → uma coisa por linha: "dois fardos de coca dois litros, e três caixas de skol"
function dividirFala(texto) {
  const t = arrumar(texto)
    .replace(new RegExp(`\\b(um|dois|tr[eê]s|cinco)\\s+(litros?)\\b`, "gi"), (_, n, l) => `${POR_EXTENSO[LeitorLista.normalizarTexto(n)]} ${l}`)
    .replace(/,\s*(?=\d+(?:[.,]\d+)?\s*(?:litros?|lts?|l|ml)\b)/gi, " ");
  return t.split(new RegExp(`\\r?\\n|;|[.!?](?=\\s|$)|,(?!\\d)|\\s+(?:e|mais)\\s+(?=${NUMERO}\\s)(?!\\d+\\s*(?:litros?|ml|l)\\b)`, "i"))
    .map((p) => p.trim()).filter(Boolean);
}

const ENCHIMENTO = /^(oi+|ola|opa|bom dia|boa tarde|boa noite|tudo bem|tudo bom|por favor|pfv|pf|por gentileza|obrigad[oa]|valeu|ai|ah|e|entao|tambem|so isso|so|eu|a[ií]|me ve|me manda|manda|mande|me envia|envia|ve pra mim|separa|separe|anota|quero|queria|gostaria de|vou querer|preciso de|coloca|coloque|adiciona|acrescenta|bota|poe|poem|mais|quanto (?:ta|esta|custa|e|fica|sai)|qual o (?:preco|valor)|preco|valor|voces tem|vcs tem|tem|vende|pra mim|do|da|de|o|a|os|as)(?=\s|,|$)[\s,]*/;
const FINAL = /[\s,]+(por favor|pfv|pf|por gentileza|obrigad[oa]|valeu|pra mim|ai|tambem)$/;

function limpar(linha) {
  let t = LeitorLista.normalizarTexto(arrumar(linha)).replace(/[?!]+/g, " ").replace(/\s+/g, " ").trim();
  for (let antes = null; antes !== t;) { antes = t; t = t.replace(ENCHIMENTO, "").replace(FINAL, "").trim(); }
  // "amstel latão 2 fardos" → "2 fardos amstel latão"
  return t.replace(/^(\D.*?)\s(\d{1,4}) (fardos?|caixas?|packs?|pacotes?|cx|fd|un|und|unid|unidades?)$/, "$2 $3 $1");
}

const trecho = (parte) => parte.trim().replace(/^(?:(?:ah|e|a[ií]|coloca|bota|p[oõ]e|manda|também|mais|me vê)[\s,]+)+/i, "").slice(0, 80);

// O leitor foi feito para uma pessoa conferir na tela; aqui quem lê é o cliente, então somos mais rígidos:
// toda palavra precisa existir de verdade no produto ("gelo" não é "Álcool Gel", "Skol lata" não é "Coca lata").
function opcoesDe(lido, produtos) {
  const nada = { opcoes: [], certo: false };
  if (!lido.produto) return nada;
  if (/^\d{4,}$/.test(lido.termo) && lido.situacao === "ok") return { opcoes: [lido.produto.codigo], certo: true };
  const buscadas = LeitorLista.palavras(lido.termo).filter((p) => p.length >= 3 && !/^\d/.test(p));
  const doProduto = (p) => LeitorLista.palavras(`${p.nome} ${p.marca} ${p.volume} ${p.categoria}`);
  const bate = (palavra, lista) => lista.some((p) => p.startsWith(palavra) || palavra === `${p}s` || palavra === `${p}es`);
  if (!buscadas.length && lido.situacao !== "ok") return nada;
  const comTodas = lido.candidatos.filter((p) => { const lista = doProduto(p); return buscadas.every((b) => bate(b, lista)); });
  // só a marca ("heineken"), e há vários produtos dela: pergunta qual, em vez de escolher
  const soMarca = buscadas.length === 1 && !/\d/.test(lido.termo) && LeitorLista.normalizarTexto(lido.produto.nome) !== lido.termo;
  if (soMarca && lido.situacao === "ok") {
    const varios = produtos.filter((p) => bate(buscadas[0], LeitorLista.palavras(`${p.nome} ${p.marca}`)));
    if (varios.length > 1) return { opcoes: varios.slice(0, 8).map((p) => p.codigo), certo: false };
  }
  if (lido.situacao === "ok" && comTodas[0] === lido.produto) return { opcoes: [lido.produto.codigo], certo: true };
  if (!comTodas.length && buscadas.some((b) => !produtos.some((p) => bate(b, doProduto(p))))) return nada;
  // achou só um pedaço das palavras e nem falou quantidade: provavelmente é conversa, não produto
  if (!comTodas.length && !lido.quantidadeDita) return nada;
  const lista = lido.situacao === "conferir" && comTodas.length ? comTodas.slice(0, 5) : [...new Set([...comTodas, ...lido.candidatos])].slice(0, 3);
  return { opcoes: lista.map((p) => p.codigo), certo: false };
}

// ---------- palavra ouvida ou escrita errado ----------

// como a palavra soa: "budvaizer" e "budweiser" ficam quase iguais; "iscol" e "skol", "eineken" e "heineken" ficam iguais
const som = (p) => p.replace(/ph/g, "f").replace(/th/g, "t").replace(/ch|sh/g, "x").replace(/lh/g, "li").replace(/nh/g, "ni").replace(/h/g, "").replace(/w/g, "v").replace(/c(?=[ei])/g, "s").replace(/[zç]/g, "s")
  .replace(/qu(?=[eio])/g, "k").replace(/[cq]/g, "k").replace(/y/g, "i").replace(/(.)\1/g, "$1").replace(/^[ei]s(?=[^aeiou])/, "s").replace(/l(?=[^aeiou]|$)/g, "u").replace(/[mn](?=[^aeiou]|$)/g, "n").replace(/e$/, "i").replace(/o$/, "u");

function distancia(a, b) {
  let linha = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const nova = [i];
    for (let j = 1; j <= b.length; j += 1) nova[j] = Math.min(linha[j] + 1, nova[j - 1] + 1, linha[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    linha = nova;
  }
  return linha[b.length];
}

const vocabularios = new WeakMap();
function vocabulario(produtos) {
  if (!vocabularios.has(produtos)) vocabularios.set(produtos, [...new Set(produtos.flatMap((p) => LeitorLista.palavras(`${p.nome} ${p.marca}`).flatMap((x) => [x, ...x.split("-")])))].filter((p) => /^\D{4,}$/.test(p)));
  return vocabularios.get(produtos);
}

// Palavra comprida aceita uma ou duas letras erradas. Curta, só se o som for igual: nela uma letra já muda o produto.
function corrigir(linha, produtos) {
  const palavras = vocabulario(produtos);
  return linha.split(" ").map((p) => {
    if (p.length < 4 || /\d/.test(p) || palavras.some((v) => v.startsWith(p))) return p;
    const limite = p.length >= 7 ? 2 : p.length === 6 ? 1 : 0;
    const notas = palavras.filter((v) => v.length >= 5 || som(v) === som(p)).map((v) => [distancia(som(p), som(v)), v]).filter(([n]) => n <= limite).sort((x, y) => x[0] - y[0]);
    return notas.length ? notas[0][1] : p;
  }).join(" ");
}

// ---------- leitura ----------

function lerItem(texto, produtos) {
  const linha = limpar(texto);
  if (!linha) return null;
  const ler = (l) => {
    const [lido] = LeitorLista.interpretar(l, produtos);
    if (!lido) return null;
    const boa = lido.quantidade >= 1 && lido.quantidade <= MAXIMO;
    return { lido, ...(boa ? opcoesDe(lido, produtos) : { opcoes: [], certo: false }) };
  };
  let achou = ler(linha);
  if (!achou) return null;
  if (!achou.opcoes.length && achou.lido.quantidadeDita) {
    const outra = corrigir(linha, produtos);
    const segunda = outra !== linha && ler(outra);
    if (segunda && segunda.opcoes.length) achou = { ...segunda, certo: false };   // adivinhou: confirma com o cliente
  }
  // "uma dúzia de latas" são 12 latas, não 12 fardos
  const embalagem = achou.lido.embalagem || (/\bduzias?\b/.test(linha) ? "UNIDADE" : null);
  return { opcoes: achou.opcoes, certo: achou.certo, quantidade: achou.lido.quantidade, quantidadeDita: achou.lido.quantidadeDita, embalagem };
}

// pedido: itens que o cliente já tem ("tira a brahma" procura primeiro no que ele pediu)
function porLeitor(texto, catalogo, pedido = []) {
  const { produtos } = catalogo;
  const jaPedidos = [...new Set(pedido.map((i) => i.codigo))].map((c) => catalogo.produto(c)).filter(Boolean);
  const doPedido = (t) => { const r = jaPedidos.length ? lerItem(t, jaPedidos) : null; return r && r.opcoes.length ? r : lerItem(t, produtos); };
  const resultado = { intencao: "outro", itens: [], naoAchei: [], consultas: [], resposta: "" };
  const pergunta = PERGUNTA.test(LeitorLista.normalizarTexto(texto));
  const por = (acao, r, original) => resultado.itens.push({ acao, opcoes: r.opcoes, certo: r.certo, quantidade: r.quantidade, quantidadeDita: r.quantidadeDita, embalagem: r.embalagem, original });

  for (const parte of dividirFala(texto)) {
    const normal = LeitorLista.normalizarTexto(parte).replace(/[.!?]+$/, "").trim();
    const original = trecho(parte);

    const troca = TROCA.map((r) => normal.match(r)).find(Boolean);
    const sai = troca && doPedido(troca[1]);
    if (sai && sai.opcoes.length) {
      const soNumero = troca[2].match(/^(\d{1,4}|uma?|dois|duas|tres|quatro|cinco|seis)( (?:fardos?|caixas?|packs?|pacotes?|unidades?|latas?|garrafas?))?$/);
      if (soNumero) { por("definir", { ...sai, quantidade: POR_EXTENSO[soNumero[1]] || Number(soNumero[1]), quantidadeDita: true, embalagem: lerEmbalagem(soNumero[2] || "") || sai.embalagem }, original); continue; }
      const entra = lerItem(troca[2], produtos);
      if (entra && entra.opcoes.length) {
        const antigo = pedido.find((i) => sai.opcoes.includes(i.codigo));
        if (!entra.quantidadeDita && antigo) Object.assign(entra, { quantidade: antigo.quantidade, quantidadeDita: true, embalagem: antigo.modalidade.startsWith("UNIDADE") ? "UNIDADE" : "EMBALAGEM" });
        por("remover", sai, original);
        por("adicionar", entra, original);
        continue;
      }
    }

    const tirar = normal.search(TIRAR) >= 0;
    const definir = !tirar && normal.search(CORRIGE) >= 0;
    const lido = tirar ? doPedido(normal.replace(TIRAR, " ")) : definir ? doPedido(normal.replace(CORRIGE, " ")) : lerItem(parte, produtos);
    if (!lido) continue;
    if (!lido.opcoes.length) {
      resultado.naoAchei.push(original);
      if (lido.quantidadeDita && !pergunta) resultado.intencao = "pedido";
    } else if (pergunta) resultado.consultas.push(...lido.opcoes);
    else por(tirar ? "remover" : definir && lido.quantidadeDita ? "definir" : "adicionar", lido, original);
  }
  if (resultado.itens.length) resultado.intencao = "pedido";
  else if (pergunta) resultado.intencao = "pergunta";
  return resultado;
}

function respostaPronta(texto, opcoes) {
  const t = simples(texto);
  return PRONTAS.filter(([chave, regra]) => opcoes[chave] && regra.test(t)).map(([chave]) => opcoes[chave].trim()).join("\n\n");
}

class Interpretador {
  constructor({ catalogo, opcoes }) { Object.assign(this, { catalogo, opcoes }); }

  interpretar(texto, { pedido = [] } = {}) {
    const lido = porLeitor(texto, this.catalogo, pedido);
    if (!lido.itens.length) lido.resposta = respostaPronta(texto, this.opcoes());
    return lido;
  }
}

module.exports = { Interpretador, adiantou, comando, lerEmbalagem, lerItem, lerQuantidade, dividirFala, porLeitor, simples };
