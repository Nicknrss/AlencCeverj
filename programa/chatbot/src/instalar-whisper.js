// Baixa o Whisper (programa + modelo) e confere a assinatura de cada arquivo.
// Usado pelo painel (Ajustes > Áudio) e pelo comando "npm run baixar-whisper".
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { Readable, Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");

const PROGRAMA = {
  url: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip",
  sha256: "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b",
};
const HF = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main";
const MODELOS = {
  grande: { url: `${HF}/ggml-large-v3-turbo-q5_0.bin`, sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2" },
  pequeno: { url: `${HF}/ggml-small-q5_1.bin`, sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb" },
};

async function baixar({ url, sha256 }, destino, aoAndar = () => {}) {
  const resposta = await fetch(url);
  if (!resposta.ok) throw new Error(`${new URL(url).host} respondeu ${resposta.status}. Tente mais tarde.`);
  const total = Number(resposta.headers.get("content-length")) || 0;
  const hash = crypto.createHash("sha256");
  let feito = 0;
  const conferir = new Transform({
    transform(parte, _c, pronto) {
      hash.update(parte);
      feito += parte.length;
      if (total) aoAndar(Math.floor((feito / total) * 100));
      pronto(null, parte);
    },
  });
  const parcial = `${destino}.parcial`;
  await pipeline(Readable.fromWeb(resposta.body), conferir, fs.createWriteStream(parcial));
  if (hash.digest("hex") !== sha256) {
    fs.rmSync(parcial);
    throw new Error("O arquivo baixado não confere. Tente de novo.");
  }
  fs.renameSync(parcial, destino);
}

async function instalarWhisper({ pasta, qual = "grande", aoAndar }) {
  if (!Object.hasOwn(MODELOS, qual)) throw new Error('Escolha "grande" ou "pequeno".');
  fs.mkdirSync(pasta, { recursive: true });
  if (process.platform === "win32") {
    const zip = path.join(pasta, "programa.zip");
    await baixar(PROGRAMA, zip);
    const extraido = path.join(pasta, "extraido");
    fs.mkdirSync(extraido, { recursive: true });
    await promisify(execFile)(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"), ["-xf", zip, "-C", extraido], { windowsHide: true });
    const programa = path.join(pasta, "programa");
    fs.mkdirSync(programa, { recursive: true });
    for (const nome of fs.readdirSync(path.join(extraido, "Release"))) {
      if (nome === "whisper-cli.exe" || /^(ggml.*|whisper)\.dll$/.test(nome)) fs.copyFileSync(path.join(extraido, "Release", nome), path.join(programa, nome));
    }
    fs.rmSync(extraido, { recursive: true });
    fs.rmSync(zip);
  }
  await baixar(MODELOS[qual], path.join(pasta, "modelo.bin"), aoAndar);
}

module.exports = { instalarWhisper };
