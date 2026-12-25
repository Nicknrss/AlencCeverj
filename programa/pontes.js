// O que cada aparelho (este computador ou um telefone) pode pedir ao programa, com as regras de quem entrou nele.
//
// main.js liga isto à janela do computador e telefone.js liga às telas abertas no telefone: a regra é uma só.
// Cada aparelho chama criarPontes() e tem a sua pessoa; os dados (fila, funcionários, catálogo) são os mesmos.

"use strict";

const cupom = require("./cupom.js");
const { noLugar, eChefia, temCargo } = require("./seguranca.js");
const { versaoDe } = require("./orcamentos.js");
const { notaDoPedido, notaDoDia } = require("./chatbot/src/pdf.js");
const { relatorioDoDia } = require("./chatbot/src/relatorios.js");

// livros: { de(pessoa) → o caixa que ela usa neste aparelho, todos() → os deste computador }
// imprimir: { lista(cupons, pix, opções), orcamento(o) }. No telefone não há impressão (telefone.js tira esses canais).
function criarPontes({ seguranca, sincronizacao, escrita, orcamentos, caixa, preferencias, robo, livros, imprimir, enviarFechamentos, cadastro, nuvem = null, telefone = false }) {
  const canais = {};
  const ponte = (canal, funcao) => { canais[canal] = funcao; };
  const { lista: imprimirLista, orcamento: imprimirCupons } = imprimir;
  const livro = () => { if (!pessoa) throw new Error("Volte ao início e entre com o seu código."); return livros.de(pessoa); };

  // Quem entrou pela tela inicial (código + cargo). Fica até clicar em Sair, outra pessoa entrar ou fechar o programa.
  let pessoa = null;
  const conferidos = new Set();        // códigos que já entraram com a senha: só eles assinam orçamento. Esvazia ao sair.
  const entrou = (quem) => { conferidos.add(quem.codigo); return quem; };
  const temAba = (nome) => Boolean(pessoa) && pessoa.telas.includes(nome);
  function precisaDaAba(nome) {
    if (!temAba(nome)) throw new Error("Volte ao início e entre com o seu código.");
  }
  const soQuem = () => ({ nome: pessoa.nome, codigo: pessoa.codigo });
  const daChefia = () => Boolean(pessoa) && eChefia(pessoa);
  // em Vendas, quem também pode ficar no caixa recebe na hora o que ele mesmo vendeu
  const recebeNaHora = () => Boolean(pessoa) && (temAba("caixa") || (temAba("consulta") && pessoa.todas.includes("caixa")));
  function precisaReceber() { if (!recebeNaHora()) precisaDaAba("caixa"); }
  const eMeu = (o) => daChefia() || Boolean(pessoa && o.atendente && o.atendente.codigo === pessoa.codigo);
  function exigirMeu(o) { if (!eMeu(o)) throw new Error("Este orçamento é de outro vendedor."); return o; }
  const VENDA_DIRETA = { nome: "Caixa", codigo: "CAIXA", cargo: "Caixa" };      // passou no caixa, sem vendedor

  function buscarOrcamento(id) {
    const orcamento = orcamentos.buscar(Number(id));
    if (!orcamento) throw new Error(`Orçamento nº ${id} não encontrado.`);
    return orcamento;
  }

  // catálogo (leitura, sem API)
  ponte("catalogo:obter", () => ({ estado: sincronizacao.resumo(), dados: sincronizacao.dados }));
  ponte("catalogo:conferir", () => sincronizacao.conferir());

  // alterações de produtos (gravação no GitHub): pede código + senha a CADA envio
  ponte("produtos:salvarAlteracoes", async (alteracoes, credenciais) => {
    const usuario = seguranca.verificar(credenciais || {}, "cadastrar");
    const resultado = await escrita.salvarAlteracoes(alteracoes, { autor: `${usuario.nome}, cód. ${usuario.codigo}` });
    sincronizacao.aceitar(resultado.texto, resultado.versao, resultado.commit);
    return { resumo: resultado.resumo, commit: resultado.commit, url: resultado.url };
  });

  // funcionários (área do proprietário)
  ponte("admin:estado", () => ({ temProprietario: seguranca.temProprietario(), sessao: seguranca.estadoSessao(), compartilhado: cadastro.dividida(), trocados: seguranca.estadoSessao() ? cadastro.trocados() : [] }));
  ponte("admin:criarProprietario", (dados) => cadastro.mudar(seguranca, () => seguranca.criarProprietario(dados)));
  ponte("admin:entrar", (credenciais) => seguranca.entrar(credenciais));
  ponte("admin:sair", () => seguranca.sair());
  ponte("admin:listar", () => seguranca.listar());
  ponte("admin:dadosParaCadastro", () => seguranca.dadosParaCadastro());
  ponte("admin:salvarUsuario", (dados) => cadastro.mudar(seguranca, () => seguranca.salvarUsuario(dados)));
  ponte("admin:removerUsuario", (id) => cadastro.mudar(seguranca, () => seguranca.removerUsuario(id)));
  ponte("descontos:autorizar", (dados) => seguranca.autorizarDesconto(dados));

  // tela inicial: quem abre cada parte
  ponte("acesso:entrar", (tela, credenciais) => { pessoa = entrou(noLugar(seguranca.entrarNaTela(credenciais || {}, String(tela)), String(tela))); return pessoa; });
  // já entrou e escolheu outra parte no início: não pede a senha de novo
  ponte("acesso:mudar", (tela) => {
    if (!pessoa || !pessoa.todas.includes(tela)) throw new Error("Volte ao início e entre com o seu código.");
    pessoa = noLugar(pessoa, tela);
    return pessoa;
  });
  // o relatório do dia tem os números da loja toda: só proprietário, com código + senha
  ponte("acesso:dono", (credenciais) => {
    const dono = seguranca.verificar(credenciais || {}, "proprietario");
    const quem = seguranca.atendente(dono.codigo);
    pessoa = entrou({ ...quem, telas: [...quem.telas, "relatorio"], todas: quem.telas });
    return pessoa;
  });
  // fora da loja, ligado só ao GitHub: lê o que o computador do chatbot mandou
  const deLonge = () => Boolean(nuvem) && nuvem.ligada() && !caixa.dividida();
  const doDia = async (dia) => {
    precisaDaAba("relatorio");
    if (deLonge()) {
      const r = await nuvem.relatorio(String(dia));
      return r ? { ...r, deLonge: true } : { ...relatorioDoDia(String(dia), { falha: "", daLoja: true, linhas: [] }), deLonge: true, enviado_em: null };
    }
    return caixa.relatorio(String(dia));
  };
  // os dias que já fecharam (meia-noite), guardados no computador do chatbot ou no servidor
  ponte("relatorio:dias", async () => {
    precisaDaAba("relatorio");
    if (deLonge()) return { falha: "", daLoja: true, dias: await nuvem.lista("dias") };
    if (!caixa.dividida()) return { falha: "", daLoja: false, dias: [] };
    try { return { falha: "", daLoja: true, dias: await robo.diasFechados() }; } catch (erro) { return { falha: erro.message, daLoja: true, dias: [] }; }
  });
  ponte("relatorio:dia", doDia);
  // notas em PDF: feitas na hora com o que já está guardado, por isso não ocupam espaço
  const emPdf = ({ nome, bytes }) => ({ nome, base64: bytes.toString("base64") });
  ponte("relatorio:pdf", async (dia) => emPdf(notaDoDia(await doDia(dia), preferencias.obter())));
  ponte("nota:pdf", async (uid) => {
    if (!pessoa) throw new Error("Volte ao início e entre com o seu código.");
    const linha = await caixa.um(String(uid));
    if (!temAba("relatorio")) {
      // o dono abre a de qualquer dia; os outros, só as de hoje que passaram por eles
      const { orcamento, recebimento } = linha;
      const recebi = Boolean(recebimento && recebimento.quem && recebimento.quem.codigo === pessoa.codigo);
      if (!eMeu(orcamento) && !recebi) throw new Error("Esta nota é de outra pessoa.");
      const hoje = new Date().toDateString();
      if (![orcamento.criado_em, recebimento && recebimento.em].some((em) => em && new Date(em).toDateString() === hoje)) throw new Error("Esta nota é de outro dia. Só o dono abre, na Área do dono.");
    }
    return emPdf(notaDoPedido(linha, preferencias.obter()));
  });

  // aba Estoque: só a chefia. Fica no computador do chatbot, um só para a loja toda. Ainda não mexe com as vendas.
  function precisaDoEstoque() {
    precisaDaAba("estoque");
    if (!caixa.dividida()) throw new Error("O estoque fica guardado no computador do chatbot. Ligue o chatbot na loja para usar.");
  }
  ponte("estoque:listar", () => { precisaDoEstoque(); return robo.estoque(); });
  ponte("estoque:movimentos", (codigo) => { precisaDoEstoque(); return robo.movimentosDoEstoque(codigo); });
  const produtoDoEstoque = (codigo) => {
    const produto = sincronizacao.dados && sincronizacao.dados.produtos.find((p) => p.codigo === codigo);
    if (!produto) throw new Error("Este produto não está no catálogo.");
    return produto;
  };
  ponte("estoque:movimentar", ({ uid, codigo, tipo, quantidade, motivo } = {}) => { precisaDoEstoque(); return robo.movimentarEstoque({ uid, codigo, nome: produtoDoEstoque(codigo).nome, tipo, quantidade, motivo, quem: soQuem() }); });
  ponte("estoque:minimo", ({ codigo, minimo = null } = {}) => { precisaDoEstoque(); produtoDoEstoque(codigo); return robo.minimoDoEstoque({ codigo, minimo }); });

  ponte("relatorio:imprimir", async (dia) => imprimirLista([cupom.cupomDoDia(await doDia(dia), preferencias.obter())]));
  // no início o código continua valendo, menos o da Área do dono, que pede a senha toda vez
  ponte("acesso:inicio", () => {
    if (pessoa) pessoa = { ...pessoa, telas: pessoa.telas.filter((t) => t !== "relatorio") };
    return pessoa;
  });
  ponte("acesso:sair", () => {
    conferidos.clear();
    pessoa = null;
  });
  // o vendedor de um orçamento, sem trocar quem está na tela
  ponte("atendente:entrar", (credenciais) => entrou(seguranca.entrarNaTela(credenciais || {}, "consulta")));

  // abas Caixa e Galpão
  ponte("caixa:listar", async () => {
    if (!temAba("galpao")) precisaDaAba("caixa");
    const aberto = temAba("caixa") ? livro().situacao() : null;
    // vendedor só vê os orçamentos dos outros quando é ele que está no caixa
    const assumir = !temAba("galpao") && !daChefia() && !temCargo(pessoa, "Caixa") && !(aberto.operador && aberto.operador.codigo === pessoa.codigo);
    const lista = await caixa.listar();
    return { ...lista, linhas: assumir ? [] : lista.linhas, aberto, assumir };
  });
  ponte("caixa:receber", async (uid, dados) => {
    precisaReceber();
    livro().exigirOperador(pessoa);
    if (!temAba("caixa")) {
      const { orcamento } = await caixa.buscar(String(uid));
      if (!orcamento.direta || !orcamento.atendente || orcamento.atendente.codigo !== pessoa.codigo) throw new Error("Este orçamento é recebido no Caixa.");
    }
    const pronto = await caixa.receber(String(uid), dados || {}, soQuem());
    livro().anotar(pronto);
    return pronto;
  });
  // Abertura, movimentos e fechamento. Quem está no caixa não recebe totais nem diferença: isso é só do dono.
  const quemEsta = () => { precisaReceber(); return `${pessoa.nome} (cód. ${pessoa.codigo})`; };
  const operando = () => { precisaDaAba("caixa"); const quem = quemEsta(); livro().exigirOperador(pessoa); return quem; };
  const notaDaAbertura = () => imprimirLista([cupom.cupomDaAbertura({ abertura: livro().exigirAberto().abertura, computador: livro().computador }, preferencias.obter())], null, { direto: true });
  // abre e já imprime a nota; se a impressora falhar, o caixa fica aberto e a tela avisa
  ponte("caixa:abrir", async (centavos) => {
    livro().abrir({ centavos, quem: quemEsta(), operador: soQuem(), cargo: pessoa.cargo });
    if (telefone) return { falha: "", semNota: true };
    try { await notaDaAbertura(); return { falha: "" }; } catch (erro) { return { falha: erro.message }; }
  });
  ponte("caixa:abertura", () => { precisaReceber(); return notaDaAbertura(); });
  ponte("caixa:situacao", () => { precisaReceber(); return livro().situacao(); });
  // sem credenciais: a própria pessoa que entrou assume o caixa
  ponte("caixa:trocar", ({ credenciais, motivo }) => {
    precisaReceber();
    if (telefone) throw new Error("No telefone cada pessoa tem o seu próprio caixa.");
    const nova = credenciais ? entrou(noLugar(seguranca.entrarNaTela(credenciais, "caixa"), "caixa")) : pessoa;
    livro().trocar({ para: nova, motivo });
    pessoa = nova;
    return pessoa;
  });
  ponte("caixa:movimentar", (dados) => livro().movimentar({ ...dados, quem: operando() }));
  ponte("caixa:fechar", (contadoCentavos) => {
    livro().fechar({ contadoCentavos, quem: operando() });
    enviarFechamentos().catch(() => {});       // se falhar, o relógio tenta de novo
  });

  // fechamentos de todos os caixas da loja: só o dono
  const lerFechamento = async (uid) => livros.todos().flatMap((l) => l.listar()).find((f) => f.uid === uid) || (deLonge() ? nuvem : robo).fechamento(String(uid));
  ponte("fechamentos:listar", async () => {
    precisaDaAba("relatorio");
    const todos = new Map(livros.todos().flatMap((l) => l.listar()).map((f) => [f.uid, { uid: f.uid, numero: f.numero, em: f.em, quem: f.quem, computador: f.computador, vendas: f.resumo.vendas, total_centavos: f.resumo.total_centavos, diferenca_centavos: f.diferenca_centavos }]));
    let falha = "";
    if (caixa.dividida()) {
      try { await enviarFechamentos(); for (const f of await robo.fechamentos()) todos.set(f.uid, f); } catch (erro) { falha = erro.message; }
    }
    if (deLonge()) for (const f of await nuvem.lista("fechamentos")) todos.set(f.uid, f);
    return { falha, daLoja: caixa.dividida() || deLonge(), fechamentos: [...todos.values()].sort((a, b) => b.em.localeCompare(a.em)) };
  });
  ponte("fechamentos:ler", (uid) => { precisaDaAba("relatorio"); return lerFechamento(uid); });
  ponte("fechamentos:imprimir", async (uid) => { precisaDaAba("relatorio"); return imprimirLista([cupom.cupomDoFechamento(await lerFechamento(uid), preferencias.obter())]); });
  ponte("caixa:tirar", (uid, credenciais) => {
    precisaDaAba("caixa");
    return caixa.tirar(String(uid), seguranca.verificar(credenciais || {}, "tirar"));
  });
  // conferiu: viu a lista (ou o que mudou nela) na tela, sem papel. assumir: pega no lugar de quem estava separando
  ponte("galpao:separar", (uid, estado, versao, { conferiu = false, assumir = false } = {}) => { precisaDaAba("galpao"); return caixa.separar(String(uid), estado, soQuem(), { versao, conferiu: conferiu === true, assumir: assumir === true }); });
  ponte("galpao:imprimir", async (uid) => {
    precisaDaAba("galpao");
    const { orcamento, separacao, correcao, situacao } = await caixa.buscar(String(uid));
    if (situacao === "cancelado") throw new Error("Este pedido foi cancelado.");
    await imprimirLista([cupom.cupomDaSeparacao(orcamento, { ...preferencias.obter(), correcao })]);
    // versao: se foi corrigido enquanto imprimia, este papel já nasceu velho e a tela avisa
    if (!separacao || correcao) await caixa.separar(String(uid), "separando", soQuem(), { versao: versaoDe(orcamento), conferiu: true, assumir: Boolean(correcao) });     // os outros veem que alguém já pegou
  });
  ponte("caixa:imprimir", async (uid) => {
    precisaReceber();
    const { orcamento, situacao, recebimento } = await caixa.buscar(String(uid));
    if (!temAba("caixa")) exigirMeu(orcamento);
    return imprimirCupons({ ...orcamento, tipo: "balcao", caixa: { situacao, recebimento } });     // no caixa sai só a nota, sem a comanda
  });

  // orçamentos e televendas
  // cada vendedor vê só os seus; a chefia vê os de todos
  ponte("orcamentos:listar", () => orcamentos.listar().filter(eMeu).reverse());
  ponte("orcamentos:meus", () => { precisaDaAba("consulta"); return caixa.meus(pessoa, daChefia()); });
  const autorizacaoDo = ({ desconto }, atendente, descontoProprio) => (desconto && desconto.autorizacao ? seguranca.conferirAutorizacao(desconto.autorizacao)
    : desconto && descontoProprio ? { ...atendente, descontoMaximo: descontoProprio } : null);     // o desconto que a própria pessoa pode dar
  ponte("orcamentos:corrigir", async (uid, pedido) => {
    precisaDaAba("consulta");
    if (!sincronizacao.dados) throw new Error("O catálogo ainda não foi carregado.");
    const { descontoProprio, telas, ...atendente } = seguranca.atendente(pessoa.codigo, "consulta");
    const pronto = await caixa.corrigir(String(uid), pedido, sincronizacao.dados, autorizacaoDo(pedido, atendente, descontoProprio), pessoa, daChefia());
    if (pedido.desconto && pedido.desconto.autorizacao) seguranca.consumirAutorizacao(pedido.desconto.autorizacao);
    caixa.sincronizar().catch(() => {});
    return pronto;
  });
  ponte("orcamentos:criar", (pedido) => {
    if (!sincronizacao.dados) throw new Error("O catálogo ainda não foi carregado.");
    const direta = pedido.vendaDireta === true && temAba("caixa");      // no caixa, sem vendedor
    if (!direta) precisaDaAba("consulta");
    if (pedido.direta) { precisaReceber(); livro().exigirOperador(pessoa); }
    const { descontoProprio, telas, ...atendente } = direta ? { ...VENDA_DIRETA, descontoProprio: 0 } : seguranca.atendente(pedido.atendente, "consulta");
    if (!direta && !conferidos.has(atendente.codigo)) throw new Error(`${atendente.nome} precisa entrar com a senha. Clique em "trocar".`);
    const idAutorizacao = pedido.desconto && pedido.desconto.autorizacao;
    const autorizacao = autorizacaoDo(pedido, atendente, descontoProprio);
    const orcamento = orcamentos.criar({ ...pedido, direta: direta || Boolean(pedido.direta) }, sincronizacao.dados, autorizacao, atendente);
    if (idAutorizacao) seguranca.consumirAutorizacao(idAutorizacao);
    caixa.sincronizar().catch(() => {});         // manda para o caixa; se falhar, o relógio tenta de novo
    return orcamento;
  });
  ponte("orcamentos:situacao", (id, situacao, credenciais) => {
    exigirMeu(buscarOrcamento(id));
    if (situacao === "cancelado") seguranca.verificar(credenciais || {}, "tirar");      // também tira da fila do caixa
    const mudou = orcamentos.mudarSituacao(Number(id), situacao, soQuem());
    if (situacao === "cancelado") caixa.desistir([Number(id)], "Pedido cancelado", soQuem()).catch(() => {});
    else caixa.sincronizar().catch(() => {});
    return mudou;
  });
  // apagar histórico: SÓ proprietário, conferindo código + senha a cada vez
  ponte("orcamentos:apagar", async (ids, credenciais) => {
    seguranca.verificar(credenciais || {}, "proprietario");
    // sai da fila do caixa antes; se a rede falhar, quem está no caixa ainda pode tirar
    await caixa.desistir(ids === "todos" ? orcamentos.listar().map((o) => o.id) : (ids || []).map(Number), "Apagado do histórico", pessoa && soQuem()).catch(() => {});
    return orcamentos.apagar(ids);
  });
  // ref: o nº deste computador ou o uid (o orçamento pode ter sido feito em outro)
  const qualquer = async (ref) => exigirMeu(typeof ref === "string" ? (await caixa.buscar(ref)).orcamento : buscarOrcamento(ref));
  ponte("orcamentos:imprimir", async (ref) => imprimirCupons(await qualquer(ref)));

  // pedidos do robô do WhatsApp
  ponte("robo:pedidos", () => robo.pedidos());
  ponte("robo:recebido", (id) => robo.recebido(id));

  // configurações do proprietário
  ponte("pix:salvar", (dados) => {
    seguranca.exigir("proprietario");
    return preferencias.salvarPix(dados);
  });
  ponte("github:definirToken", async (token) => {
    seguranca.exigir("proprietario");
    preferencias.definirToken(token);
    return escrita.testar();
  });
  ponte("github:removerToken", () => {
    seguranca.exigir("proprietario");
    preferencias.removerToken();
  });
  ponte("github:testar", () => escrita.testar());

  // demitido ou de cargo novo: no telefone perde o acesso na hora
  const conferirPessoa = () => {
    if (!pessoa) return;
    let atual = null;
    try { atual = seguranca.atendente(pessoa.codigo); } catch { /* saiu do cadastro */ }
    if (!atual || atual.cargo !== pessoa.cargo) canais["acesso:sair"]();
  };

  return { canais, temAba, conferirPessoa, quem: () => pessoa, meuOrcamento: (id) => exigirMeu(buscarOrcamento(id)), exigirDono: () => seguranca.exigir("proprietario") };
}

module.exports = { criarPontes };
