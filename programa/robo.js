// Robô do WhatsApp (projeto zap-pedidos): busca os pedidos que o cliente confirmou e a loja aprovou,
// para a aba Televendas. O robô pode estar neste computador ou em outro da loja.
// Endereço e chave ficam em Configurações (a chave é guardada criptografada pelo Windows).

"use strict";

function limparEndereco(texto) {
  let url;
  try { url = new URL(String(texto || "").trim()); } catch { throw new Error("Endereço do robô inválido. Exemplo: http://192.168.0.10:3210"); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("O endereço do robô precisa começar com http:// ou https://");
  return url.origin;
}

class RoboWhatsapp {
  // obter() → { endereco, chave } ou null se não foi configurado
  constructor({ obter, buscar = fetch }) {
    this.obter = obter;
    this.buscar = buscar;
  }

  // recusas: respostas de erro que quem chamou sabe tratar
  async pedir(caminho, metodo = "GET", corpo = undefined, recusas = []) {
    const ligacao = this.obter();
    if (!ligacao) throw new Error("Configure o robô do WhatsApp em Configurações (área do proprietário).");
    let resposta;
    try {
      resposta = await this.buscar(`${ligacao.endereco}${caminho}`, {
        method: metodo, headers: { Authorization: `Bearer ${ligacao.chave}`, ...(corpo ? { "Content-Type": "application/json" } : {}) }, body: corpo && JSON.stringify(corpo), redirect: "error", signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new Error("Não consegui falar com o robô do WhatsApp. Confira se ele está aberto e se o endereço está certo.");
    }
    if (resposta.status === 401) throw new Error("O robô não aceitou a chave. Copie de novo em Ajustes, no painel do robô.");
    if (recusas.includes(resposta.status)) return null;
    if (resposta.status === 404) throw new Error("O computador do chatbot está com uma versão antiga do programa. Atualize lá.");
    if (!resposta.ok) throw new Error(`O robô respondeu com erro (${resposta.status}).`);
    return resposta.json();
  }

  async pedidos() {
    const { pedidos } = await this.pedir("/programa/pedidos");
    if (!Array.isArray(pedidos)) throw new Error("O endereço respondeu, mas não parece ser o robô.");
    return pedidos;
  }

  // ---------- fila do caixa ----------

  filaDoCaixa() { return this.lerFila("/programa/caixa"); }

  // tudo o que a loja fez entre dois horários (ms)
  filaDoPeriodo(de, ate) { return this.lerFila(`/programa/caixa/periodo/${de}/${ate}`); }

  async lerFila(caminho) {
    const fila = await this.pedir(caminho);
    if (!Array.isArray(fila.lista) || !Array.isArray(fila.pedidos)) throw new Error("O endereço respondeu, mas não parece ser o robô.");
    return fila;
  }

  mandarFechamento(f) { return this.pedir("/programa/caixa/fechamentos", "POST", f); }
  async fechamentos() { return (await this.pedir("/programa/caixa/fechamentos")).fechamentos; }
  async fechamento(uid) { return (await this.pedir(`/programa/caixa/fechamentos/${encodeURIComponent(uid)}`)).fechamento; }

  mandarParaCaixa(uid, dados, soSeNovo = false) { return this.pedir("/programa/caixa", "POST", { uid, dados, soSeNovo }); }

  // versao: a que quem pediu estava vendo; se mudou no meio, não vale (false)
  async corrigirNoCaixa(uid, dados, versao) {
    return (await this.pedir(`/programa/caixa/${encodeURIComponent(uid)}/corrigir`, "POST", { dados, versao }, [409])) !== null;
  }

  async separarNoGalpao(uid, separacao, versao = undefined) {
    return (await this.pedir(`/programa/caixa/${encodeURIComponent(uid)}/separar`, "POST", { separacao, versao }, [409])) !== null;
  }

  // false = alguém já recebeu ou tirou da fila
  async decidirNoCaixa(uid, situacao, recebimento, versao = undefined) {
    return (await this.pedir(`/programa/caixa/${encodeURIComponent(uid)}/decidir`, "POST", { situacao, recebimento, versao }, [409])) !== null;
  }

  // depois de emitido aqui, o pedido sai da lista do robô
  recebido(id) {
    if (!Number.isInteger(id) || id < 1) throw new Error("Pedido inválido.");
    return this.pedir(`/programa/pedidos/${id}/recebido`, "POST");
  }
}

module.exports = { RoboWhatsapp, limparEndereco };
