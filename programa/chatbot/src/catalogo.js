// Produtos e preços da loja. Duas origens:
//   "github"  → acompanha data/produtos_e_precos.json de um repositório (sincronizacao.js)
//   "arquivo" → um JSON no próprio computador, no mesmo formato; relido quando muda
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { Sincronizacao } = require("./sincronizacao.js");
const { MODALIDADES, paraCentavos, validar } = require("./regras-catalogo.js");

const NOMES = (tipo) => ({ UNIDADE_NORMAL: "Unidade", EMBALAGEM_NORMAL: tipo, EMBALAGEM_COMERCIO: `${tipo} comércio`, UNIDADE_COMERCIO: "Unidade comércio" });

// formato do JSON → formato que o leitor de lista usa (preços em centavos)
function paraLeitor(dados) {
  return dados.produtos.filter((p) => p.ativo).map((p) => {
    const tipo = p.embalagem ? p.embalagem.tipo : "Unidade";
    const quantidade = p.embalagem ? p.embalagem.quantidade : 1;
    return {
      codigo: p.codigo, nome: p.nome, marca: p.marca || "", volume: p.volume || "", categoria: p.categoria,
      codigo_barras: p.codigo_barras || "", outros_codigos: p.outros_codigos || [], so_unidade: !p.embalagem, tipo_embalagem: tipo, quantidade_embalagem: quantidade,
      precos: MODALIDADES.map(([modalidade, chave]) => ({
        modalidade,
        nome: p.embalagem && modalidade.startsWith("EMBALAGEM") ? `${NOMES(tipo)[modalidade]} c/ ${quantidade}` : NOMES(tipo)[modalidade],
        valor_centavos: paraCentavos(p.precos[chave]),
        oculto: !p.embalagem && modalidade.startsWith("EMBALAGEM"),
      })),
    };
  });
}

class Catalogo {
  constructor() {
    this.usar({ produtos: [] });
  }

  usar(dados) {
    this.produtos = paraLeitor(dados);
    this.porCodigo = new Map(this.produtos.map((p) => [p.codigo, p]));
  }

  produto(codigo) {
    return this.porCodigo.get(codigo) || null;
  }

  estado() {
    return this.sincronizacao ? this.sincronizacao.resumo() : { situacao: "atualizado", mensagem: "Catálogo do computador.", totalProdutos: this.produtos.length };
  }

  iniciar(origem, pastaDados, raiz) {
    if (origem.tipo === "arquivo") {
      const arquivo = path.resolve(raiz, origem.caminho);
      const ler = () => {
        const dados = JSON.parse(fs.readFileSync(arquivo, "utf8"));
        const erros = validar(dados);
        if (erros.length) throw new Error(`Catálogo com erro: ${erros[0]}`);
        this.usar(dados);
      };
      ler();
      fs.watchFile(arquivo, { interval: 5000 }, () => { try { ler(); } catch (e) { console.error(e.message); } });
      this.parar = () => fs.unwatchFile(arquivo);
      return Promise.resolve();
    }
    if (origem.tipo !== "github") throw new Error(`Tipo de catálogo desconhecido: ${origem.tipo}`);
    const pasta = path.join(pastaDados, "catalogo");
    this.sincronizacao = new Sincronizacao({
      urlGit: `https://github.com/${origem.repositorio}.git`,
      urlRaw: `https://raw.githubusercontent.com/${origem.repositorio}`,
      ramo: origem.ramo || "main",
      pastaCopia: pasta,
      pastaEmbutida: pasta,
      aoMudar: (_estado, mudou) => { if (mudou) this.usar(this.sincronizacao.dados); },
    });
    this.sincronizacao.iniciar((origem.conferirACadaMinutos || 1) * 60000);
    if (this.sincronizacao.dados) this.usar(this.sincronizacao.dados);
    this.parar = () => this.sincronizacao.parar();
    return this.sincronizacao.conferir();
  }

  parar() {}
}

module.exports = { Catalogo, paraLeitor };
