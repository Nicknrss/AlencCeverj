// Relatórios. Do dia: todos os pedidos da loja (para o dono). Fechamento do caixa: tudo o que ESTE computador recebeu desde o último fechamento, e o relatório de cada um.
//
// - aberto.json: o que já foi recebido e ainda não foi fechado. 0001.json, 0002.json…: os fechamentos.
// - O número do próximo fechamento fica no aberto.json: se o computador desligar bem no meio, nada conta duas vezes.

"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const MAXIMO_NA_LISTA = 60;
const { soma, resumir, linhaDoRelatorio } = require("./chatbot/src/relatorios.js");      // as mesmas contas do painel web

// sangria: dinheiro que sai da gaveta para o cofre. suprimento: dinheiro que entra (troco). saida: gasto pago com o dinheiro do caixa.
const MOVIMENTOS = { sangria: "Sangria", suprimento: "Suprimento", saida: "Saída" };

// ---------- quem ficou no caixa ----------

const FIM_DO_TURNO = "Fim do turno";
const VOLTOU = "Voltou";
const minutosEntre = (de, ate) => Math.max(0, Math.round((Date.parse(ate) - Date.parse(de)) / 60000));

function operadorDe({ abertura, trocas }) {
  if (trocas.length) return trocas[trocas.length - 1].para;
  return (abertura && abertura.operador) || null;
}

// Cada saída para intervalo (ou outro motivo) até a pessoa voltar ao caixa. ate: null = ainda não voltou.
function ausenciasDe({ trocas }) {
  return trocas.flatMap((t, i) => {
    if (t.motivo === FIM_DO_TURNO || t.motivo === VOLTOU) return [];
    const volta = trocas.slice(i + 1).find((x) => x.para.codigo === t.de.codigo);
    return [{ quem: t.de, substituto: t.para, motivo: t.motivo, de: t.em, ate: volta ? volta.em : null, minutos: volta ? minutosEntre(t.em, volta.em) : null }];
  });
}

// Os períodos de cada pessoa, com o que foi recebido em cada um.
function turnosDe({ abertura, trocas, recebimentos }, fim) {
  if (!abertura.operador) return [];
  const inicios = [{ quem: abertura.operador, de: abertura.em }, ...trocas.map((t) => ({ quem: t.para, de: t.em }))];
  return inicios.map((p, i) => {
    const ate = i + 1 < inicios.length ? inicios[i + 1].de : fim;
    const ultimo = i + 1 === inicios.length;
    const dele = recebimentos.filter((r) => (i === 0 || r.em >= p.de) && (ultimo || r.em < ate));
    return { ...p, ate, minutos: minutosEntre(p.de, ate), vendas: dele.length, total_centavos: soma(dele, "total_centavos") };
  });
}

function conferirValor(centavos, minimo = 0) {
  if (!Number.isInteger(centavos) || centavos < minimo || centavos > 100000000) throw new Error("Digite o valor em dinheiro.");
}

class LivroCaixa {
  constructor(pasta, computador = "") { this.pasta = pasta; this.computador = computador; this.enviados = new Set(); }

  arquivo(numero) { return path.join(this.pasta, `${String(numero).padStart(4, "0")}.json`); }

  gravar(arquivo, dados) {
    fs.mkdirSync(this.pasta, { recursive: true });
    fs.writeFileSync(`${arquivo}.tmp`, `${JSON.stringify(dados, null, 2)}\n`, "utf8");
    fs.renameSync(`${arquivo}.tmp`, arquivo);
  }

  gravarAberto(dados) { this.gravar(path.join(this.pasta, "aberto.json"), dados); }

  numeros() {
    if (!fs.existsSync(this.pasta)) return [];
    return fs.readdirSync(this.pasta).filter((n) => /^\d{4,}\.json$/.test(n)).map((n) => parseInt(n, 10)).sort((a, b) => b - a);
  }

  // abertura: null = caixa fechado
  ler() {
    const novo = () => ({ numero: (this.numeros()[0] || 0) + 1, abertura: null, trocas: [], movimentos: [], recebimentos: [] });
    const arquivo = path.join(this.pasta, "aberto.json");
    if (!fs.existsSync(arquivo)) return novo();
    const aberto = JSON.parse(fs.readFileSync(arquivo, "utf8"));       // estragado: melhor avisar do que recomeçar do zero
    return fs.existsSync(this.arquivo(aberto.numero)) ? novo() : { ...novo(), ...aberto };
  }

  exigirAberto() {
    const aberto = this.ler();
    if (!aberto.abertura) throw new Error("Abra o caixa primeiro: diga quanto dinheiro há na gaveta.");
    return aberto;
  }

  // para a tela: quem está no caixa e quem saiu e ainda não voltou
  situacao() {
    const aberto = this.ler();
    return { ...aberto, operador: operadorDe(aberto), ausentes: ausenciasDe(aberto).filter((a) => !a.ate) };
  }

  // só quem está no caixa mexe nele; outra pessoa precisa trocar o usuário antes (assim o relatório fica certo)
  exigirOperador({ codigo }) {
    const operador = operadorDe(this.exigirAberto());
    if (operador && operador.codigo !== codigo) throw new Error(`${operador.nome} está no caixa. Troque o usuário do caixa para continuar.`);
  }

  trocar({ para, motivo }, agora = new Date()) {
    const aberto = this.exigirAberto();
    const de = operadorDe(aberto);
    if (!de) throw new Error("Feche o caixa e abra de novo para usar a troca.");
    if (de.codigo === para.codigo) throw new Error(`${de.nome} já está no caixa.`);
    const voltou = ausenciasDe(aberto).some((a) => !a.ate && a.quem.codigo === para.codigo);
    const texto = voltou ? VOLTOU : String(motivo || "").trim().slice(0, 60);
    if (!texto) throw new Error("Escolha o motivo da troca.");
    aberto.trocas.push({ de, para: { nome: para.nome, codigo: para.codigo }, motivo: texto, em: agora.toISOString() });
    this.gravarAberto(aberto);
  }

  abrir({ centavos, quem, operador = null, cargo = "" }, agora = new Date()) {
    conferirValor(centavos);
    const aberto = this.ler();
    if (aberto.abertura) throw new Error("O caixa já está aberto.");
    this.gravarAberto({ ...aberto, abertura: { centavos, quem, operador, cargo, em: agora.toISOString() } });
  }

  movimentar({ tipo, centavos, motivo, quem }, agora = new Date()) {
    if (!Object.hasOwn(MOVIMENTOS, tipo)) throw new Error("Movimento inválido.");
    conferirValor(centavos, 1);
    const texto = String(motivo || "").trim().slice(0, 120);
    if (tipo === "saida" && !texto) throw new Error("Diga com o que o dinheiro foi gasto.");
    const aberto = this.exigirAberto();
    aberto.movimentos.push({ tipo, centavos, motivo: texto, quem, em: agora.toISOString() });
    this.gravarAberto(aberto);
  }

  // linha: o que o caixa.js devolve ao receber
  anotar(linha) {
    const aberto = this.ler();
    if (aberto.recebimentos.some((x) => x.uid === linha.uid)) return;
    aberto.recebimentos.push({ ...linhaDoRelatorio(linha), quem: linha.recebimento && linha.recebimento.quem ? linha.recebimento.quem.nome : "" });
    this.gravarAberto(aberto);
  }

  // Quem fecha só conta a gaveta. O que deveria ter e a diferença ficam no relatório, que é do dono: nada disso volta para o caixa.
  fechar({ contadoCentavos, quem }, agora = new Date()) {
    conferirValor(contadoCentavos);
    const aberto = this.exigirAberto();
    const resumo = resumir(aberto.recebimentos);
    const movimentos = Object.fromEntries(Object.keys(MOVIMENTOS).map((tipo) => [tipo, soma(aberto.movimentos.filter((m) => m.tipo === tipo), "centavos")]));
    const esperado = aberto.abertura.centavos + resumo.pagamentos.dinheiro.total_centavos + movimentos.suprimento - movimentos.sangria - movimentos.saida;
    const [ultimo] = this.numeros();
    this.gravar(this.arquivo(aberto.numero), {
      uid: crypto.randomUUID(), computador: this.computador, ...aberto, em: agora.toISOString(), quem, resumo, totais_movimentos: movimentos,
      turnos: turnosDe(aberto, agora.toISOString()), ausencias: ausenciasDe(aberto),
      anterior_centavos: ultimo ? this.buscar(ultimo).contado_centavos : null,       // o que ficou na gaveta no fechamento anterior
      esperado_centavos: esperado, contado_centavos: contadoCentavos, diferenca_centavos: contadoCentavos - esperado,
    });
    this.gravarAberto({ numero: aberto.numero + 1, abertura: null, trocas: [], movimentos: [], recebimentos: [] });
  }

  buscar(numero) { return JSON.parse(fs.readFileSync(this.arquivo(numero), "utf8")); }

  listar() { return this.numeros().slice(0, MAXIMO_NA_LISTA).map((n) => this.buscar(n)); }

  // manda para o computador do chatbot o que ele ainda não tem (mandar de novo não duplica)
  async enviar(robo) {
    for (const numero of this.numeros().slice(0, MAXIMO_NA_LISTA)) {
      if (this.enviados.has(numero)) continue;
      await robo.mandarFechamento(this.buscar(numero));
      this.enviados.add(numero);
    }
  }
}

module.exports = { LivroCaixa, MOVIMENTOS };
