// Pix "copia e cola" (BR Code) com o valor do orçamento, para o QR Code do cupom e do PDF.
//
// É o formato padrão do Banco Central (EMV): uma sequência de campos "ID + tamanho + valor".
// Não precisa de API do banco: qualquer app de banco lê. É um Pix ESTÁTICO: cobra o valor certo,
// mas não avisa quando o cliente paga.
//
// A chave, o nome e a cidade vêm das Configurações do programa (só o proprietário muda);
// o valor vem SEMPRE do orçamento salvo.

"use strict";

function campo(identificador, valor) {
  return `${identificador}${String(valor.length).padStart(2, "0")}${valor}`;
}

// O BR Code só aceita letras simples: "Brasília" → "BRASILIA", cortado no tamanho máximo.
function soAscii(texto, tamanho) {
  return String(texto || "").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 ]/g, "").toUpperCase().trim().slice(0, tamanho).trim();
}

// CRC16-CCITT (polinômio 0x1021, começa em 0xFFFF): o "dígito verificador" do BR Code.
function crc16(texto) {
  let crc = 0xffff;
  for (const byte of Buffer.from(texto, "ascii")) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

// identificador (txid): até 25 letras/números, aparece no extrato do banco
function montarPix({ chave, nome, cidade }, valorCentavos, identificador = "***") {
  if (!chave || !(valorCentavos > 0)) throw new Error("Pix precisa de chave e de valor maior que zero.");
  const txid = String(identificador).replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";
  const conta = campo("00", "br.gov.bcb.pix") + campo("01", String(chave).trim());
  const texto = campo("00", "01")                                    // versão do formato
    + campo("26", conta)                                             // quem recebe: a chave Pix
    + campo("52", "0000")                                            // categoria do comércio (não informada)
    + campo("53", "986")                                             // moeda: real
    + campo("54", `${Math.floor(valorCentavos / 100)}.${String(valorCentavos % 100).padStart(2, "0")}`)
    + campo("58", "BR")
    + campo("59", soAscii(nome, 25) || "RECEBEDOR")
    + campo("60", soAscii(cidade, 15) || "BRASILIA")
    + campo("62", campo("05", txid))
    + "6304";                                                        // o CRC vem por último e cobre tudo antes
  return texto + crc16(texto);
}

// Pix do orçamento, ou null se o Pix não estiver configurado
function pixDoOrcamento(configPix, orcamento) {
  if (!configPix || !configPix.chave || !(orcamento.total_centavos > 0)) return null;
  return montarPix(configPix, orcamento.total_centavos, `ORC${orcamento.id}`);
}

module.exports = { montarPix, pixDoOrcamento, crc16 };
