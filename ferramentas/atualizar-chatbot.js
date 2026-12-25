// Traz o chatbot (projeto zap-pedidos) para dentro do programa, em programa/chatbot/.
// O chatbot é alterado SÓ no zap-pedidos; aqui é cópia. Depois de mudar lá:
//   node ferramentas/atualizar-chatbot.js [pasta do zap-pedidos]     (padrão: ao lado deste projeto)
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const origem = path.resolve(process.argv[2] || path.join(__dirname, "..", "..", "zap-pedidos"));
const destino = path.join(__dirname, "..", "programa", "chatbot");
const LOJA = "cervejao-alencar";
const pacote = JSON.parse(fs.readFileSync(path.join(origem, "package.json"), "utf8"));
if (pacote.name !== "zap-pedidos") throw new Error(`Não é o projeto zap-pedidos: ${origem}`);

fs.rmSync(destino, { recursive: true, force: true });
for (const item of ["src", "publico", `lojas/${LOJA}.json`, `lojas/${LOJA}`]) fs.cpSync(path.join(origem, item), path.join(destino, item), { recursive: true });
fs.rmSync(path.join(destino, "src", "index.js"));       // só serve para rodar sem o aplicativo
fs.writeFileSync(path.join(destino, "LEIA-ME.md"), `Cópia do projeto zap-pedidos ${pacote.version}. Não altere aqui: mude lá e rode \`node ferramentas/atualizar-chatbot.js\`.\n`);

const nosso = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "programa", "package.json"), "utf8")).dependencies;
const faltam = Object.keys(pacote.dependencies).filter((d) => !nosso[d]);
console.log(`Chatbot ${pacote.version} copiado.${faltam.length ? ` Instale em programa/: ${faltam.join(", ")}` : ""}`);
