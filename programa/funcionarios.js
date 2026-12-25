// Os mesmos funcionários em todos os computadores da loja, e no de casa.
//
// - A lista que vale fica no servidor: o GitHub (nuvem.js), o computador do chatbot ou um servidor na internet. Cada programa guarda uma
//   cópia no seguranca.json, para entrar e vender mesmo sem rede.
// - Cadastrar, mudar e apagar precisam do servidor: assim ninguém fica com uma lista diferente.
// - Na primeira ligação, junta: quem só existia neste computador entra na lista da loja. Código repetido de outra
//   pessoa ganha um código novo, e a tela avisa.
// - Sem servidor, vale só neste computador, como antes.

"use strict";

const TENTATIVAS = 3;
const igual = (a, b) => a.codigo === b.codigo && a.nome.trim().toLowerCase() === b.nome.trim().toLowerCase();

class CadastroDaLoja {
  // seguranca: a deste computador; robo: quem guarda a lista { funcionarios(), salvarFuncionarios() }; dividida(): há servidor?; aoMudar(): a lista mudou por fora
  constructor({ seguranca, robo, dividida, aoMudar = () => {} }) {
    Object.assign(this, { seguranca, robo, dividida, aoMudar });
    this.fila = Promise.resolve();
  }

  // uma coisa de cada vez: buscar a lista no meio de um cadastro desfaria o cadastro
  emFila(funcao) {
    const vez = this.fila.then(funcao);
    this.fila = vez.catch(() => {});
    return vez;
  }

  sincronizar() { return this.emFila(() => this.buscar()); }

  async buscar() {
    if (!this.dividida()) return;
    for (let i = 0; i < TENTATIVAS; i++) {
      const daLoja = await this.robo.funcionarios();
      const aqui = this.seguranca.ler();
      const { servidor = null } = aqui;
      if (servidor && servidor.lista === daLoja.lista) {
        if (servidor.versao !== daLoja.versao) this.guardar(aqui, daLoja, daLoja.usuarios);
        return;
      }
      const { usuarios, trocados } = this.juntar(daLoja.usuarios, aqui.usuarios);
      if (usuarios.length === daLoja.usuarios.length) {          // nada novo aqui
        if (usuarios.length) this.guardar(aqui, daLoja, usuarios);
        return;
      }
      if (!daLoja.versao && !this.seguranca.temProprietario()) return;
      const nova = await this.robo.salvarFuncionarios({ base: daLoja.versao, usuarios });
      if (nova) { this.guardar({ ...aqui, trocados }, nova, usuarios); return; }
    }
    throw new Error("O cadastro mudou em outro computador agora. Tente de novo.");
  }

  juntar(daLoja, daqui) {
    const usuarios = [...daLoja];
    const trocados = [];
    for (const u of daqui) {
      if (usuarios.some((x) => x.id === u.id || igual(x, u))) continue;          // vale o cadastro da loja
      if (!usuarios.some((x) => x.codigo === u.codigo)) { usuarios.push(u); continue; }
      const codigo = this.seguranca.proximoCodigo({ usuarios: [...usuarios, ...daqui] });
      usuarios.push({ ...u, codigo });
      trocados.push({ nome: u.nome, de: u.codigo, para: codigo });
    }
    return { usuarios, trocados };
  }

  guardar(aqui, { lista, versao }, usuarios) {
    this.seguranca.gravar({ ...aqui, usuarios, servidor: { lista, versao } });
    this.aoMudar();
  }

  // Cadastra, muda ou apaga. quem: a Seguranca de quem está mexendo (o computador ou um telefone).
  mudar(quem, funcao) {
    return this.emFila(async () => {
      if (!this.dividida()) {
        const resultado = funcao();
        const { servidor, ...dados } = quem.ler();               // mudou longe do servidor: na próxima ligação, junta
        if (servidor) quem.gravar(dados);
        return resultado;
      }
      await this.buscar().catch((erro) => { throw new Error(`O cadastro vale para a loja toda, e agora não consegui falar com o servidor. ${erro.message}`); });
      const antes = quem.ler();
      const { sessao } = quem;
      const resultado = funcao();
      const depois = quem.ler();
      let nova = null;
      try {
        nova = await this.robo.salvarFuncionarios({ base: antes.servidor ? antes.servidor.versao : 0, usuarios: depois.usuarios });
        if (!nova) throw new Error("O cadastro mudou em outro computador agora. Confira e salve de novo.");
      } catch (erro) {
        quem.gravar(antes);
        quem.sessao = sessao;
        throw erro;
      }
      this.guardar(depois, nova, depois.usuarios);
      return resultado;
    });
  }

  // códigos trocados na primeira ligação, para o dono avisar as pessoas
  trocados() { return this.seguranca.ler().trocados || []; }
}

module.exports = { CadastroDaLoja };
