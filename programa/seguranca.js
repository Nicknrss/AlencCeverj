// Funcionários, senhas administrativas e autorização de descontos.
//
// - Cada pessoa tem um CÓDIGO DE FUNCIONÁRIO próprio (ex.: 001; só o proprietário pode mudar),
//   um CARGO (Proprietário, Administrativo, Gerente, Caixa, Vendedor, Funcionário... ou outro)
//   e uma SENHA. Para entrar ou autorizar um desconto: código + senha.
// - O que cada cargo pode fazer fica na tabela PERMISSOES logo abaixo (fácil de mudar com o tempo).
//   Proprietário pode tudo (inclusive gerenciar os funcionários). Pode haver vários proprietários, mas nunca zero.
// - Desconto: cada pessoa tem o seu desconto máximo (%), definido pelo proprietário.
// - OPERADOR: quem está no caixa agora (entra com código + senha e fica até trocar ou fechar o programa).
//   Todo orçamento grava o nome e o código do operador.
// - Ficam SÓ neste computador (seguranca.json na pasta do programa), nunca no GitHub:
//   o repositório é público. A senha nunca é guardada, só um "hash" scrypt com sal.
// - Errou a senha 5 vezes seguidas: espera 30 segundos.
// - Esqueceu todas as senhas de proprietário: apague o seguranca.json (todos os funcionários somem
//   e o programa pede para criar o primeiro proprietário de novo).

"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const TAMANHO_MINIMO = 4;
const SESSAO_MINUTOS = 15;
const AUTORIZACAO_MINUTOS = 10;
const ERROS_ATE_BLOQUEAR = 5;
const BLOQUEIO_SEGUNDOS = 30;
const PROPRIETARIO = "Proprietário";
const CARGOS_SUGERIDOS = [PROPRIETARIO, "Administrativo", "Gerente", "Caixa", "Vendedor", "Funcionário"];

// O que cada cargo pode fazer além de consultar preços e montar orçamentos (que todos podem).
// Cargo que não está aqui (ex.: Caixa, ou um cargo novo digitado) só consulta e monta orçamento.
const PERMISSOES = {
  [PROPRIETARIO]: ["cadastrar", "proprietario"],
  Administrativo: ["cadastrar"],
};

function pode(usuario, permissao) {
  return (PERMISSOES[usuario.cargo] || []).includes(permissao);
}

function gerarHash(senha, sal) {
  return crypto.scryptSync(senha, Buffer.from(sal, "hex"), 32, { N: 16384, r: 8, p: 1 }).toString("hex");
}

function confere(senha, usuario) {
  const esperado = Buffer.from(usuario.hash, "hex");
  const digitado = Buffer.from(gerarHash(senha, usuario.sal), "hex");
  return esperado.length === digitado.length && crypto.timingSafeEqual(esperado, digitado);
}

function eProprietario(usuario) {
  return usuario.cargo === PROPRIETARIO;
}

function publico(usuario) {
  const { sal, hash, podeCadastrar, ...resto } = usuario;
  return { ...resto, proprietario: eProprietario(usuario), podeCadastrar: pode(usuario, "cadastrar") };
}

function limparCodigo(codigo) {
  return String(codigo || "").trim().toUpperCase();
}

function limparCargo(cargo) {
  const texto = String(cargo || "").trim().replace(/\s+/g, " ");
  // "proprietario", "PROPRIETÁRIO"... = Proprietário
  const sugerido = CARGOS_SUGERIDOS.find((c) => c.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    === texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase());
  return sugerido || texto;
}

class Seguranca {
  constructor(arquivo, agora = () => Date.now()) {
    this.arquivo = arquivo;
    this.agora = agora;
    this.sessao = null;
    this.operador = null;
    this.autorizacoes = new Map();
    this.erros = 0;
    this.bloqueadoAte = 0;
  }

  // ---------- arquivo ----------

  ler() {
    let dados;
    try {
      dados = JSON.parse(fs.readFileSync(this.arquivo, "utf8"));
    } catch {
      return { usuarios: [] };
    }
    // arquivo da versão 1.1.0-beta (sem código nem cargo): dá um código a cada um, na ordem
    let proximo = this.proximoCodigo(dados);
    for (const u of dados.usuarios) {
      if (!u.codigo) { u.codigo = proximo; proximo = String(Number(proximo) + 1).padStart(3, "0"); }
      if (!u.cargo) u.cargo = u.papel === "proprietario" ? PROPRIETARIO : "Administrativo";
      delete u.papel;
    }
    return dados;
  }

  gravar(dados) {
    fs.mkdirSync(path.dirname(this.arquivo), { recursive: true });
    fs.writeFileSync(`${this.arquivo}.tmp`, `${JSON.stringify(dados, null, 2)}\n`, "utf8");
    fs.renameSync(`${this.arquivo}.tmp`, this.arquivo);
  }

  // próximo código numérico livre: 001, 002, ...
  proximoCodigo(dados = this.ler()) {
    const maior = dados.usuarios.reduce((m, u) => (/^\d+$/.test(u.codigo || "") ? Math.max(m, Number(u.codigo)) : m), 0);
    return String(maior + 1).padStart(3, "0");
  }

  // ---------- conferir código + senha ----------

  identificar(codigo, senha) {
    const agora = this.agora();
    if (agora < this.bloqueadoAte) {
      const segundos = Math.ceil((this.bloqueadoAte - agora) / 1000);
      throw new Error(`Muitas tentativas erradas. Espere ${segundos} segundos.`);
    }
    const usuario = this.ler().usuarios.find((u) => u.codigo === limparCodigo(codigo));
    if (!usuario || !confere(String(senha || ""), usuario)) {
      this.erros += 1;
      if (this.erros >= ERROS_ATE_BLOQUEAR) {
        this.erros = 0;
        this.bloqueadoAte = agora + BLOQUEIO_SEGUNDOS * 1000;
      }
      throw new Error("Código ou senha incorretos.");
    }
    this.erros = 0;
    return usuario;
  }

  validarSenhaNova(senha) {
    if (typeof senha !== "string" || senha.length < TAMANHO_MINIMO) {
      throw new Error(`A senha precisa ter pelo menos ${TAMANHO_MINIMO} caracteres.`);
    }
  }

  validarCodigoNovo(codigo, dados) {
    if (!/^[A-Z0-9-]{1,10}$/.test(codigo)) throw new Error("O código do funcionário precisa ter de 1 a 10 letras ou números (ex.: 001).");
    if (dados.usuarios.some((u) => u.codigo === codigo)) throw new Error(`O código ${codigo} já é de outro funcionário.`);
  }

  // ---------- primeiro proprietário ----------

  temProprietario() {
    return this.ler().usuarios.some(eProprietario);
  }

  criarProprietario({ codigo, nome, senha }) {
    if (this.temProprietario()) throw new Error("Já existe proprietário. Os outros são criados em Configurações → Funcionários.");
    const dados = this.ler();
    const usuario = this.montarNovo(dados, { codigo, nome, senha, cargo: PROPRIETARIO });
    dados.usuarios.push(usuario);
    this.gravar(dados);
    return this.abrirSessao(usuario);
  }

  montarNovo(dados, { codigo, nome, senha, cargo, descontoMaximo = 0 }) {
    const codigoLimpo = limparCodigo(codigo) || this.proximoCodigo(dados);
    this.validarCodigoNovo(codigoLimpo, dados);
    const nomeLimpo = String(nome || "").trim();
    if (!nomeLimpo) throw new Error("Digite o nome.");
    const cargoLimpo = limparCargo(cargo);
    if (!cargoLimpo) throw new Error("Escolha ou digite o cargo.");
    this.validarSenhaNova(senha);
    const sal = crypto.randomBytes(16).toString("hex");
    const usuario = {
      id: crypto.randomUUID(), codigo: codigoLimpo, nome: nomeLimpo, cargo: cargoLimpo,
      descontoMaximo: 0, sal, hash: gerarHash(senha, sal),
      criadoEm: new Date(this.agora()).toISOString(),
    };
    this.aplicarDesconto(usuario, descontoMaximo);
    return usuario;
  }

  aplicarDesconto(usuario, descontoMaximo) {
    delete usuario.podeCadastrar;   // campo das versões antigas: agora quem decide é o cargo
    if (eProprietario(usuario)) {   // proprietário pode qualquer desconto
      usuario.descontoMaximo = 100;
      return;
    }
    const limite = Number(descontoMaximo);
    if (!Number.isFinite(limite) || limite < 0 || limite > 100) throw new Error("O desconto máximo precisa ser de 0 a 100%.");
    usuario.descontoMaximo = limite;
  }

  // ---------- sessão (cadastro de produtos e configurações) ----------

  abrirSessao(usuario) {
    this.sessao = { usuario: publico(usuario), expira: this.agora() + SESSAO_MINUTOS * 60 * 1000 };
    return this.estadoSessao();
  }

  entrar({ codigo, senha }) {
    return this.abrirSessao(this.identificar(codigo, senha));
  }

  sair() {
    this.sessao = null;
  }

  estadoSessao() {
    if (this.sessao && this.agora() > this.sessao.expira) this.sessao = null;
    return this.sessao ? { ...this.sessao.usuario, expiraEm: new Date(this.sessao.expira).toISOString() } : null;
  }

  // Confere a permissão e renova a sessão (cada ação dá mais 15 minutos).
  exigir(permissao) {
    const usuario = this.estadoSessao();
    if (!usuario) throw new Error("Entre com o código e a senha de funcionário.");
    this.conferirPermissao(usuario, permissao);
    this.sessao.expira = this.agora() + SESSAO_MINUTOS * 60 * 1000;
    return usuario;
  }

  conferirPermissao(usuario, permissao) {
    if (!permissao || pode(usuario, permissao)) return;
    if (permissao === "proprietario") throw new Error(`${usuario.nome} (${usuario.cargo}) não é proprietário.`);
    if (permissao === "cadastrar") {
      throw new Error(`${usuario.nome} (${usuario.cargo}) não pode cadastrar, editar ou excluir produtos. Só Proprietário e Administrativo.`);
    }
    throw new Error("Sem permissão.");
  }

  // Confere código + senha para UMA ação (ex.: salvar produtos), sem deixar ninguém "logado".
  verificar({ codigo, senha }, permissao) {
    const usuario = publico(this.identificar(codigo, senha));
    this.conferirPermissao(usuario, permissao);
    return usuario;
  }

  // ---------- operador do caixa (quem atende; vai em todo orçamento) ----------

  entrarOperador({ codigo, senha }) {
    const usuario = publico(this.identificar(codigo, senha));
    this.operador = { id: usuario.id, nome: usuario.nome, codigo: usuario.codigo, cargo: usuario.cargo };
    return this.operador;
  }

  sairOperador() {
    this.operador = null;
  }

  operadorAtual() {
    if (!this.operador) return null;
    // se o proprietário mudou o nome/código/cargo (ou apagou a pessoa), acompanha
    const usuario = this.ler().usuarios.find((u) => u.id === this.operador.id);
    if (!usuario) { this.operador = null; return null; }
    this.operador = { id: usuario.id, nome: usuario.nome, codigo: usuario.codigo, cargo: usuario.cargo };
    return this.operador;
  }

  // ---------- funcionários (só proprietários) ----------

  listar() {
    this.exigir("proprietario");
    return this.ler().usuarios.map(publico);
  }

  dadosParaCadastro() {
    this.exigir("proprietario");
    const dados = this.ler();
    return {
      proximoCodigo: this.proximoCodigo(dados),
      cargos: [...new Set([...CARGOS_SUGERIDOS, ...dados.usuarios.map((u) => u.cargo)])],
    };
  }

  salvarUsuario({ id, codigo, nome, cargo, senha, descontoMaximo }) {
    this.exigir("proprietario");
    const dados = this.ler();

    if (!id) {
      const usuario = this.montarNovo(dados, { codigo, nome, senha, cargo, descontoMaximo });
      dados.usuarios.push(usuario);
      this.gravar(dados);
      return publico(usuario);
    }

    const usuario = dados.usuarios.find((u) => u.id === id);
    if (!usuario) throw new Error("Esse funcionário não existe mais.");
    // o proprietário pode mudar o código (orçamentos antigos continuam com o código da época)
    if (codigo !== undefined && limparCodigo(codigo) !== usuario.codigo) {
      const novoCodigo = limparCodigo(codigo);
      this.validarCodigoNovo(novoCodigo, { usuarios: dados.usuarios.filter((u) => u.id !== usuario.id) });
      usuario.codigo = novoCodigo;
    }
    const nomeLimpo = String(nome || "").trim();
    if (!nomeLimpo) throw new Error("Digite o nome.");
    const cargoLimpo = limparCargo(cargo);
    if (!cargoLimpo) throw new Error("Escolha ou digite o cargo.");
    const deixaDeSerProprietario = eProprietario(usuario) && cargoLimpo !== PROPRIETARIO;
    if (deixaDeSerProprietario && dados.usuarios.filter(eProprietario).length === 1) {
      throw new Error("Esse é o único proprietário. Cadastre outro proprietário antes de mudar o cargo dele.");
    }
    if (senha) {
      this.validarSenhaNova(senha);
      usuario.sal = crypto.randomBytes(16).toString("hex");
      usuario.hash = gerarHash(senha, usuario.sal);
    }
    usuario.nome = nomeLimpo;
    usuario.cargo = cargoLimpo;
    this.aplicarDesconto(usuario, descontoMaximo);
    this.gravar(dados);
    if (this.sessao && this.sessao.usuario.id === usuario.id) this.sessao.usuario = publico(usuario);
    return publico(usuario);
  }

  removerUsuario(id) {
    const quem = this.exigir("proprietario");
    const dados = this.ler();
    const usuario = dados.usuarios.find((u) => u.id === id);
    if (!usuario) return;
    if (eProprietario(usuario) && dados.usuarios.filter(eProprietario).length === 1) {
      throw new Error("Não dá para apagar o único proprietário.");
    }
    dados.usuarios = dados.usuarios.filter((u) => u.id !== id);
    this.gravar(dados);
    if (usuario.id === quem.id) this.sair();
  }

  // ---------- descontos especiais ----------

  // Pede código + senha na hora do desconto e confere o limite da pessoa.
  autorizarDesconto({ codigo, senha, percentual }) {
    const usuario = this.identificar(codigo, senha);
    const pedido = Number(percentual);
    if (!Number.isFinite(pedido) || pedido <= 0) throw new Error("Desconto inválido.");
    if (pedido > usuario.descontoMaximo + 1e-9) {
      throw new Error(`${usuario.nome} (${usuario.cargo}) pode dar no máximo ${usuario.descontoMaximo}% de desconto.`);
    }
    const id = crypto.randomUUID();
    this.autorizacoes.set(id, {
      nome: usuario.nome, codigo: usuario.codigo, cargo: usuario.cargo, descontoMaximo: usuario.descontoMaximo,
      expira: this.agora() + AUTORIZACAO_MINUTOS * 60 * 1000,
    });
    return { id, nome: usuario.nome, codigo: usuario.codigo, cargo: usuario.cargo, descontoMaximo: usuario.descontoMaximo };
  }

  // Cada autorização vale para UM orçamento: conferir antes de salvar, consumir depois de salvo.
  conferirAutorizacao(id) {
    const autorizacao = this.autorizacoes.get(id);
    if (!autorizacao || this.agora() > autorizacao.expira) {
      this.autorizacoes.delete(id);
      throw new Error("A autorização do desconto venceu. Peça a senha de novo.");
    }
    return autorizacao;
  }

  consumirAutorizacao(id) {
    this.autorizacoes.delete(id);
  }
}

module.exports = { Seguranca, TAMANHO_MINIMO, PROPRIETARIO, CARGOS_SUGERIDOS, PERMISSOES };
