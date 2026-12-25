// Endereço escrito do jeito do cliente: achar no meio da mensagem e separar nos campos do Televendas.
"use strict";

const FORTE = "rua|avenida|av\\.?|travessa|alameda|quadra|qd\\.?|q\\.|conjunto|conj\\.?|lote|bloco|ch[áa]cara|condom[íi]nio|rodovia|estrada|q[neirsm][a-z]?\\s?\\d+";
const COMECO = new RegExp(`(?:^|[\\s,.;:])((?:(?:${FORTE})(?=[\\s,\\d]|$)|(?:meu\\s+)?endere[çc]o\\s*(?:é|e|:)|(?:para\\s+|pra\\s+)?(?:entregar|entrega|levar|leva|manda)\\s+(?:aqui\\s+)?(?:em|na|no|para|pra)\\s+(?=.*(?:${FORTE}|casa|n[ºo°]|n[úu]mero)))[\\s\\S]*)`, "i");
// linha que continua o endereço da linha de cima
const CONTINUA = /^\s*(?:bairro|casa|apto|apartamento|bloco|lote|cep|n[ºo°]|n[úu]mero|complemento|refer[êe]ncia|ponto de refer|perto|pr[óo]ximo|ao lado|em frente|atr[áa]s|setor|cidade|sobradinho|planaltina|port[ãa]o)\b/i;
const ROTULO = /^(?:(?:meu\s+)?endere[çc]o\s*(?:é|e|:)?|(?:para\s+|pra\s+)?(?:entregar|entrega|levar|leva|manda)\s+(?:aqui\s+)?(?:em|na|no|para|pra))\s*:?\s*/i;

// "2 fardos coca, entregar na quadra 8 conjunto A casa 3" → { endereco, resto: "2 fardos coca" }; null se não houver endereço completo
function acharEndereco(texto) {
  const linhas = String(texto).split(/\r?\n/);
  for (let i = 0; i < linhas.length; i += 1) {
    const m = linhas[i].match(COMECO);
    if (!m) continue;
    const partes = [m[1]];
    let fim = i + 1;
    while (fim < linhas.length && (CONTINUA.test(linhas[fim]) || COMECO.test(linhas[fim]))) { partes.push(linhas[fim]); fim += 1; }
    const endereco = partes.map((p) => p.trim().replace(/[,.;]+$/, "")).join(", ").replace(ROTULO, "").replace(/\s+/g, " ").trim();
    if (endereco.length < 8 || !(/\d/.test(endereco) || /sem n[úu]mero|\bs\/?n\b/i.test(endereco))) continue;
    const antes = linhas[i].slice(0, m.index).replace(/[\s,.;:]+(?:e|para|pra)?\s*$/i, "");
    return { endereco: endereco.slice(0, 300), resto: [...linhas.slice(0, i), antes, ...linhas.slice(fim)].join("\n").trim() };
  }
  return null;
}

const pontas = (t) => t.replace(/^[\s,.;–-]+|[\s,;–-]+$/g, "").trim();

// Só separa o que reconhece; o que sobrar fica em "endereco". Nada do que o cliente escreveu se perde.
function separarEndereco(texto) {
  let t = pontas(String(texto || "").replace(/\s+/g, " "));
  const r = { endereco: t, numero: "", bairro: "", complemento: "", referencia: "" };
  const ref = t.match(/[\s,.;-]*(?:(?:com\s+)?(?:ponto de\s+)?refer[êe]ncia\s*(?:é|e|:)?\s*|(?=\b(?:perto d|pr[óo]xim[oa] |ao lado d|em frente|atr[áa]s d)))(.+)$/i);
  if (ref && ref.index > 5) { r.referencia = pontas(ref[1]); t = pontas(t.slice(0, ref.index)); }
  const comp = t.match(/[\s,-]+((?:(?:apto\.?|apartamento|ap|andar|sala|loja|fundos|sobrado|kitnet)\b\s*(?:\d+\s?[a-z]?\b)?))/i);
  if (comp && comp.index > 5) { r.complemento = pontas(comp[1]); t = `${t.slice(0, comp.index)}, ${t.slice(comp.index + comp[0].length)}`; }
  const num = t.match(/[\s,]+(?:casa|n[ºo°]\.?|n[úu]mero|num\.?)\s*(\d+\s?-?\s?[a-z]?)\b/i) || t.match(/,\s*(\d+\s?[a-z]?)(?=\s*(?:,|$))/i) || t.match(/[\s,]+(sem n[úu]mero|s\/n)\b/i);
  if (num && num.index > 3) {
    r.numero = pontas(num[1]);
    const depois = pontas(t.slice(num.index + num[0].length)).replace(/(?:\s*,\s*)+/g, ", ");
    t = pontas(t.slice(0, num.index));
    r.bairro = pontas(depois.replace(/^bairro\s*:?\s*/i, ""));
  }
  r.endereco = pontas(t).replace(/(?:\s*,\s*)+/g, ", ");
  return r;
}

module.exports = { acharEndereco, separarEndereco };
