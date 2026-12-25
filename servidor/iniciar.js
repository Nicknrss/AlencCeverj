// Servidor da loja na internet: o mesmo chatbot do programa (programa/chatbot), sem janela.
// Guarda conversas, pedidos, fila do caixa e fechamentos em PASTA_DADOS. O https fica na frente (Caddyfile).
"use strict";

process.env.TZ = process.env.TZ || "America/Sao_Paulo";      // o relatório do dia vai da meia-noite às 23:59 daqui

const fs = require("node:fs");
const path = require("node:path");

const chatbot = [path.join(__dirname, "chatbot"), path.join(__dirname, "..", "programa", "chatbot")].find((p) => fs.existsSync(p));
const { criarRobo } = require(path.join(chatbot, "src", "robo.js"));

const LOJA = "cervejao-alencar";
const porta = Number(process.env.PORTA) || 3210;
const pasta = path.resolve(process.env.PASTA_DADOS || path.join(__dirname, "dados"));

const robo = criarRobo({ nomeLoja: LOJA, pastaDados: path.join(pasta, LOJA), pastaWhisper: path.join(pasta, "whisper") });
robo.iniciar(porta).then(() => {
  console.log(`${robo.loja.nome}: servidor ligado na porta ${porta}.`);
  if (robo.acesso.codigoInicial) console.log(`PRIMEIRO ACESSO, código: ${robo.acesso.codigoInicial}`);
}).catch((erro) => { console.error(erro.message); process.exit(1); });

let saindo = false;
for (const sinal of ["SIGINT", "SIGTERM"]) process.on(sinal, () => { if (!saindo) { saindo = true; robo.parar().finally(() => process.exit(0)); } });
