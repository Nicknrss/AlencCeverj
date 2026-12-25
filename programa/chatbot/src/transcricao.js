// Áudio → texto, no próprio computador (whisper.cpp). O áudio não sai da máquina e é apagado em seguida.
"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const TAMANHO_MAXIMO = 16 * 1024 * 1024;

// O WhatsApp grava em OGG/Opus a 48 kHz; o Whisper quer WAV a 16 kHz com um canal só.
async function opusParaWav(ogg) {
  const { OggOpusDecoder } = await import("ogg-opus-decoder");
  const decodificador = new OggOpusDecoder();
  await decodificador.ready;
  try {
    const { channelData, samplesDecoded, sampleRate } = await decodificador.decodeFile(new Uint8Array(ogg));
    if (!samplesDecoded) throw new Error("o áudio está vazio");
    const passo = sampleRate / 16000;
    const total = Math.floor(samplesDecoded / passo);
    const wav = Buffer.alloc(44 + total * 2);
    wav.write("RIFF", 0); wav.writeUInt32LE(36 + total * 2, 4); wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
    wav.write("data", 36); wav.writeUInt32LE(total * 2, 40);
    for (let i = 0; i < total; i += 1) {
      // média das amostras vizinhas (e dos canais): evita chiado ao reduzir a frequência
      const inicio = Math.floor(i * passo);
      const fim = Math.min(samplesDecoded, Math.max(inicio + 1, Math.floor((i + 1) * passo)));
      let soma = 0;
      for (const canal of channelData) for (let j = inicio; j < fim; j += 1) soma += canal[j];
      const valor = Math.max(-1, Math.min(1, soma / ((fim - inicio) * channelData.length)));
      wav.writeInt16LE(Math.round(valor * 32767), 44 + i * 2);
    }
    return wav;
  } finally {
    decodificador.free();
  }
}

class Transcritor {
  constructor({ pasta, vocabulario = "" }) {
    this.pasta = pasta;
    this.vocabulario = vocabulario;
    this.fila = Promise.resolve();
  }

  arquivos() {
    const programa = process.env.WHISPER_PROGRAMA || path.join(this.pasta, "programa", process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli");
    const modelo = process.env.WHISPER_MODELO || path.join(this.pasta, "modelo.bin");
    return { programa, modelo, pronto: fs.existsSync(programa) && fs.existsSync(modelo) };
  }

  pronto() { return this.arquivos().pronto; }

  // um áudio por vez, para não travar o computador da loja
  transcrever(audio) {
    const vez = this.fila.then(() => this.agora(audio));
    this.fila = vez.catch(() => {});
    return vez;
  }

  async agora(audio) {
    const { programa, modelo, pronto } = this.arquivos();
    if (!pronto) throw new Error('Whisper não instalado. Instale em Ajustes > Áudio.');
    if (audio.length > TAMANHO_MAXIMO) throw new Error("áudio grande demais");
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "zap-audio-"));
    try {
      const arquivo = path.join(pasta, "audio.wav");
      fs.writeFileSync(arquivo, audio.subarray(0, 4).toString("latin1") === "OggS" ? await opusParaWav(audio) : audio);
      const nucleos = Math.max(1, Math.min(6, Math.floor(os.cpus().length / 2)));
      const argumentos = ["-m", modelo, "-f", arquivo, "-l", "pt", "-nt", "-np", "-t", String(nucleos)];
      if (this.vocabulario) argumentos.push("--prompt", this.vocabulario);
      const saida = await this.rodar(programa, argumentos);
      // descarta marcações como [música] ou (risos)
      return saida.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, " ").replace(/\s+/g, " ").trim();
    } finally {
      fs.rmSync(pasta, { recursive: true, force: true });
    }
  }

  rodar(programa, argumentos) {
    return new Promise((resolver, rejeitar) => {
      const processo = spawn(programa, argumentos, { windowsHide: true, timeout: 180000 });
      const saida = [];
      let erro = "";
      processo.stdout.on("data", (d) => saida.push(d));
      processo.stderr.on("data", (d) => { erro = (erro + d).slice(-500); });
      processo.on("error", rejeitar);
      processo.on("close", (codigo) => {
        if (codigo === 0) resolver(Buffer.concat(saida).toString("utf8"));
        else rejeitar(new Error(`o Whisper parou (${codigo}): ${erro.trim()}`));
      });
    });
  }
}

module.exports = { Transcritor, opusParaWav };
