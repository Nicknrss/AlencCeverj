// Qual loja este robô atende (lojas/<nome>.json) e as opções que o dono muda pelo painel.
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const RAIZ = path.join(__dirname, "..");

function carregarLoja(nome) {
  if (!/^[a-z0-9-]+$/.test(nome)) throw new Error(`Nome de loja inválido: "${nome}".`);
  const arquivo = path.join(RAIZ, "lojas", `${nome}.json`);
  if (!fs.existsSync(arquivo)) throw new Error(`Não achei a loja "${nome}" (lojas/${nome}.json).`);
  return { id: nome, ...JSON.parse(fs.readFileSync(arquivo, "utf8")) };
}

// Opções do painel: valor padrão e como conferir o que chega da tela.
const umDe = (...valores) => (v) => valores.includes(v);
const inteiro = (min, max) => (v) => Number.isInteger(v) && v >= min && v <= max;
const texto = (max) => (v) => typeof v === "string" && v.length <= max;
const OPCOES = {
  roboLigado: [true, umDe(true, false)],
  canal: ["nenhum", umDe("nenhum", "qrcode", "oficial")],
  // "automatico": o robô manda a lista com os valores; "manual": alguém confere antes
  envioOrcamento: ["automatico", umDe("automatico", "manual")],
  esperaSegundos: [8, inteiro(1, 60)],          // junta mensagens seguidas antes de responder
  pausaHoras: [4, inteiro(1, 72)],              // quanto tempo o robô fica quieto quando alguém assume
  taxaEntregaCentavos: [null, (v) => v === null || inteiro(0, 100000)(v)],
  // textos que o robô manda quando perguntam; vazio = chama alguém da loja
  respostaHorario: ["", texto(600)],
  respostaEndereco: ["", texto(600)],
  respostaEntrega: ["", texto(600)],
  respostaPagamento: ["", texto(600)],
  // frases que a equipe usa ao escrever, uma por linha
  frasesProntas: ["Só um momento, já te respondo.\nSeu pedido está sendo separado.\nSeu pedido saiu para entrega.\nObrigado pela preferência!", texto(3000)],
  // endereço HTTPS para usar o painel fora do Wi-Fi da loja (vazio = só na loja)
  enderecoPublico: ["", (v) => v === "" || (typeof v === "string" && v.length <= 200 && /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(v))],
};

class Opcoes {
  constructor(banco, loja) {
    this.banco = banco;
    this.loja = loja;
  }

  obter() {
    const salvas = this.banco.lerConfig("opcoes", {});
    const resultado = {};
    for (const [chave, [padrao, valida]] of Object.entries(OPCOES)) {
      const daLoja = chave in this.loja ? this.loja[chave] : padrao;
      resultado[chave] = chave in salvas && valida(salvas[chave]) ? salvas[chave] : daLoja;
    }
    return resultado;
  }

  salvar(mudancas) {
    const salvas = this.banco.lerConfig("opcoes", {});
    for (const [chave, valor] of Object.entries(mudancas || {})) {
      if (!OPCOES[chave]) throw new Error(`Opção desconhecida: ${chave}.`);
      if (!OPCOES[chave][1](valor)) throw new Error(`Valor inválido em "${chave}".`);
      salvas[chave] = valor;
    }
    this.banco.gravarConfig("opcoes", salvas);
    return this.obter();
  }
}

// Cores da loja (lojas/<nome>.json) por cima das cores do painel. Só aceita cor em hexadecimal.
function temaDaLoja(loja) {
  const bloco = (cores) => Object.entries(cores || {}).map(([nome, cor]) => {
    if (!/^[a-z0-9-]+$/.test(nome) || !/^#[0-9a-f]{6}$/i.test(cor)) throw new Error(`Cor inválida na loja: ${nome}.`);
    return `--${nome}: ${cor};`;
  }).join(" ");
  const { claro, escuro } = loja.cores || {};
  return `:root { ${bloco(claro)} }\n@media (prefers-color-scheme: dark) { :root { ${bloco(escuro)} } }\n`;
}

module.exports = { RAIZ, carregarLoja, temaDaLoja, Opcoes };
