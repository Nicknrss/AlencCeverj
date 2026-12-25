// Quem entra no painel: dono (tudo) ou vendedor (conversas e pedidos). Senhas guardadas com scrypt.
"use strict";

const crypto = require("node:crypto");

const DURACAO = 30 * 24 * 3600 * 1000;
const hashToken = (t) => crypto.createHash("sha256").update(t).digest("hex");

function gerarSenha(senha) {
  const sal = crypto.randomBytes(16);
  return `${sal.toString("hex")}:${crypto.scryptSync(senha, sal, 32).toString("hex")}`;
}

function conferirSenha(senha, guardada) {
  const [sal, hash] = guardada.split(":");
  return crypto.timingSafeEqual(crypto.scryptSync(senha, Buffer.from(sal, "hex"), 32), Buffer.from(hash, "hex"));
}

const FALSA = gerarSenha(crypto.randomBytes(16).toString("hex"));

class Acesso {
  constructor(banco) {
    this.banco = banco;
    this.falhas = new Map();
    // código mostrado só na janela do programa: impede que um estranho crie o primeiro dono
    banco.coluna("usuarios", "programa", "TEXT");      // código do funcionário no programa da loja
    this.codigoInicial = this.temDono() ? null : crypto.randomInt(100000, 1000000).toString();
    this.errosCodigo = 0;
  }

  temDono() { return this.banco.sql("SELECT COUNT(*) AS n FROM usuarios WHERE papel = 'dono'").get().n > 0; }

  listar() { return this.banco.sql("SELECT id, nome, papel FROM usuarios ORDER BY nome").all(); }

  criar({ nome, senha, papel }) {
    const limpo = String(nome || "").trim().replace(/\s+/g, " ");
    if (limpo.length < 2 || limpo.length > 40) throw new Error("Digite o nome (2 a 40 letras).");
    if (typeof senha !== "string" || senha.length < 8 || senha.length > 200) throw new Error("A senha precisa ter pelo menos 8 caracteres.");
    if (!["dono", "vendedor"].includes(papel)) throw new Error("Tipo de acesso inválido.");
    if (this.banco.sql("SELECT 1 FROM usuarios WHERE nome = ?").get(limpo)) throw new Error("Já existe alguém com esse nome.");
    this.banco.sql("INSERT INTO usuarios (nome, senha, papel) VALUES (?, ?, ?)").run(limpo, gerarSenha(senha), papel);
  }

  primeiroAcesso({ codigo, nome, senha }) {
    if (!this.codigoInicial) throw new Error("O primeiro acesso já foi feito.");
    if (this.errosCodigo >= 10) throw new Error("Muitas tentativas. Reinicie o programa para gerar outro código.");
    if (String(codigo).trim() !== this.codigoInicial) { this.errosCodigo += 1; throw new Error("Código errado. Ele aparece na janela do programa."); }
    this.criar({ nome, senha, papel: "dono" });
    this.codigoInicial = null;
    return this.entrar({ nome, senha });
  }

  entrar({ nome, senha }) {
    const chave = String(nome || "").trim().toLowerCase().slice(0, 40);
    const f = this.falhas.get(chave);
    if (f && f.ate > Date.now()) throw new Error("Muitas tentativas. Espere 30 segundos.");
    const usuario = this.banco.sql("SELECT * FROM usuarios WHERE nome = ?").get(chave);
    const certo = conferirSenha(String(senha || "").slice(0, 200), usuario ? usuario.senha : FALSA);
    if (!usuario || !certo) {
      const n = (f ? f.n : 0) + 1;
      if (this.falhas.size > 1000) this.falhas.clear();
      this.falhas.set(chave, { n: n % 5, ate: n >= 5 ? Date.now() + 30000 : 0 });
      throw new Error("Nome ou senha errados.");
    }
    this.falhas.delete(chave);
    return this.abrirSessao(usuario.id, DURACAO);
  }

  abrirSessao(id, duracao) {
    const token = crypto.randomBytes(32).toString("base64url");
    this.banco.sql("DELETE FROM sessoes WHERE expira_em < ?").run(Date.now());
    this.banco.sql("INSERT INTO sessoes VALUES (?, ?, ?)").run(hashToken(token), id, Date.now() + duracao);
    return { token, duracao };
  }

  // Quem já entrou no programa da loja (código + senha de lá) entra aqui como a mesma pessoa, sem outra senha.
  // Só o programa chama isto, com a chave dele. Assim o relatório mostra quem atendeu de verdade.
  entrarPeloPrograma({ codigo, nome, dono }) {
    const cod = String(codigo || "").trim().slice(0, 20);
    const limpo = String(nome || "").trim().replace(/\s+/g, " ").slice(0, 40);
    if (!cod || limpo.length < 2) throw new Error("Funcionário inválido.");
    const papel = dono === true ? "dono" : "vendedor";
    let u = this.banco.sql("SELECT * FROM usuarios WHERE programa = ?").get(cod);
    const xara = this.banco.sql("SELECT * FROM usuarios WHERE nome = ?").get(limpo);
    // já tinha acesso ao painel com este nome: é a mesma pessoa, a não ser que isso desse poder de dono a quem não é
    if (!u && xara && !xara.programa && (papel === "dono" || xara.papel === "vendedor")) u = xara;
    if (!u) {
      const r = this.banco.sql("INSERT INTO usuarios (nome, senha, papel, programa) VALUES (?, ?, ?, ?)").run(xara ? `${limpo} (${cod})` : limpo, gerarSenha(crypto.randomBytes(24).toString("hex")), papel, cod);
      u = { id: Number(r.lastInsertRowid) };
    } else this.banco.sql("UPDATE usuarios SET papel = ?, programa = ?, nome = ? WHERE id = ?").run(papel, cod, !xara || xara.id === u.id ? limpo : u.nome, u.id);
    if (papel === "dono") this.codigoInicial = null;
    return this.abrirSessao(u.id, 12 * 3600000);
  }

  quem(token) {
    if (!token) return null;
    return this.banco.sql("SELECT u.id, u.nome, u.papel FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id WHERE s.token = ? AND s.expira_em > ?").get(hashToken(token), Date.now()) || null;
  }

  sair(token) { if (token) this.banco.sql("DELETE FROM sessoes WHERE token = ?").run(hashToken(token)); }

  remover(id, eu) {
    if (id === eu) throw new Error("Você não pode remover o seu próprio acesso.");
    this.banco.sql("DELETE FROM usuarios WHERE id = ?").run(id);
  }

  // ---------- chave do programa de orçamentos ----------
  chavePrograma() {
    let chave = this.banco.lerConfig("chavePrograma");
    if (!chave) { chave = crypto.randomBytes(24).toString("base64url"); this.banco.gravarConfig("chavePrograma", chave); }
    return chave;
  }

  chaveValida(cabecalho) {
    const a = Buffer.from(hashToken(String(cabecalho || "").replace(/^Bearer /, "")));
    return crypto.timingSafeEqual(a, Buffer.from(hashToken(this.chavePrograma())));
  }
}

module.exports = { Acesso };
