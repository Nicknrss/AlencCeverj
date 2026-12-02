// Manda bytes "crus" (RAW, ESC/POS) para uma impressora instalada no Windows — a térmica do cupom.
//
// O Electron não sabe fazer isso sozinho, então usamos o próprio PowerShell do Windows, que chama
// o spooler (winspool.drv: OpenPrinter / StartDocPrinter / WritePrinter). Não precisa instalar nada.
// Funciona com a Elgin i9 no driver "Generic / Text Only" (como no sistema antigo).

"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");

const SCRIPT = String.raw`
param([string]$Impressora, [string]$Arquivo)
$ErrorActionPreference = "Stop"
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ImpressoraRaw {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO { public string pDocName; public string pOutputFile; public string pDataType; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool OpenPrinter(string nome, out IntPtr h, IntPtr padrao);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern int StartDocPrinter(IntPtr h, int nivel, DOCINFO doc);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr h, byte[] dados, int tamanho, out int escritos);
  public static void Enviar(string impressora, byte[] dados) {
    IntPtr h;
    if (!OpenPrinter(impressora, out h, IntPtr.Zero)) throw new Exception("Impressora nao encontrada: " + impressora);
    try {
      DOCINFO doc = new DOCINFO(); doc.pDocName = "Orcamento"; doc.pDataType = "RAW";
      if (StartDocPrinter(h, 1, doc) == 0) throw new Exception("A impressora recusou o documento.");
      try {
        StartPagePrinter(h);
        int escritos;
        if (!WritePrinter(h, dados, dados.Length, out escritos) || escritos != dados.Length) throw new Exception("Falha ao enviar para a impressora.");
        EndPagePrinter(h);
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
  }
}
"@
[ImpressoraRaw]::Enviar($Impressora, [System.IO.File]::ReadAllBytes($Arquivo))
`;

function enviarRaw(nomeImpressora, bytes) {
  if (!nomeImpressora) return Promise.reject(new Error("Escolha a impressora do cupom em Configurações."));
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "alenc-cupom-"));
  const script = path.join(pasta, "imprimir.ps1");
  const arquivo = path.join(pasta, "cupom.bin");
  // BOM no começo: o PowerShell 5 lê o script como UTF-8
  fs.writeFileSync(script, `﻿${SCRIPT}`, "utf8");
  fs.writeFileSync(arquivo, bytes);
  return new Promise((resolver, rejeitar) => {
    execFile("powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, "-Impressora", nomeImpressora, "-Arquivo", arquivo],
      { windowsHide: true, timeout: 30000 },
      (erro, _saida, saidaErro) => {
        fs.rmSync(pasta, { recursive: true, force: true });
        if (erro) {
          const tudo = String(saidaErro || erro.message);
          const motivos = {
            "Impressora nao encontrada": "impressora não encontrada. Confira o nome em Configurações → Impressão.",
            "A impressora recusou": "a impressora recusou o documento.",
            "Falha ao enviar": "falha ao enviar (desligada, sem papel ou cabo solto?).",
          };
          const achado = Object.keys(motivos).find((m) => tudo.includes(m));
          rejeitar(new Error(`Não consegui imprimir na "${nomeImpressora}": ${achado ? motivos[achado] : "erro desconhecido do Windows."}`));
        } else {
          resolver();
        }
      });
  });
}

module.exports = { enviarRaw };
