// A conversa com cada cliente, do "oi" até o pedido aprovado.
//
//   livre → (duvida, quantidade, embalagem) → mais → entrega → endereco → nome → pagamento → aguardando → livre
//                                              ("está certo?")                             ↘ confirmar, revisao (a loja confere antes)
//
// proximo() olha o que ainda falta saber e faz UMA pergunta por vez. O que o cliente já disse
// (ou já está no cadastro dele) não é perguntado de novo.
//
// Regras que valem sempre:
//  - O robô nunca fecha pedido sozinho: o cliente vê a lista e diz se está certa; depois a loja aprova.
//  - A lista é perguntada UMA vez. Se ele disser que falta ou sobra algo, o robô altera e segue, sem perguntar de novo.
//  - Mensagens seguidas do mesmo cliente são juntadas antes de responder.
//  - O "sim" do cliente só vale para o orçamento que ele viu: se um preço mudou, vai um novo.
//  - Prioridade para a loja. Verde: normal. Amarela: recebeu a lista e só responde por áudio. Vermelha: o robô e o
//    cliente não se entendem (pode não saber ler), e uma pessoa é chamada. O cliente não fica sabendo disso.
//  - Alguém da loja escreveu para o cliente (painel ou celular)? O robô fica quieto naquela conversa.
"use strict";

const { Vendas } = require("./vendas.js");
const LeitorLista = require("./leitor-lista.js");
const { Clientes } = require("./clientes.js");
const { separarEndereco } = require("./endereco.js");
const { adiantou, comando, dividirFala, lerEmbalagem, lerItem, lerQuantidade, simples } = require("./interpretador.js");
const O = require("./orcamento.js");

const LIMITE_POR_HORA = 30;           // evita conversa sem fim com outro robô
const HORA = 3600000;
const ESTADO_VAZIO = () => ({ etapa: "livre", itens: [], duvidas: [], naoAchei: [], faltou: [], visto: null, completo: false, aceito: false, comValores: false, nome: "", entrega: {}, tentativas: 0 });
const NOME = /^\p{L}[\p{L}'. -]{1,59}$/u;
const DADOS = ["entrega", "telefone", "endereco", "nome", "pagamento"];
const NUMERO_FALADO = { um: "1", uma: "1", dois: "2", duas: "2", tres: "3", quatro: "4", cinco: "5" };
const LISTA_CERTA = "Está certo?\n\n*1* - Sim, é só isso\n*2* - Não, falta ou está errado";
const RESPONDEU = ["mais", "confirmar"];      // etapas em que o cliente está olhando a lista

// por que não vendeu: o vendedor escolhe ao concluir a conversa
const MOTIVOS = ["Achou caro", "Produto em falta", "Comprou em outro lugar", "Desistiu", "Parou de responder", "Outro motivo"];

class Atendimento {
  constructor({ banco, catalogo, interpretador, transcrever, opcoes, loja, enviar, avisar = () => {}, registrar = console }) {
    Object.assign(this, { banco, catalogo, interpretador, transcrever, opcoes, loja, enviar, avisar, registrar });
    this.vendas = new Vendas({ banco, motivos: MOTIVOS });
    this.clientes = new Clientes(banco);
    this.esperas = new Map();
    this.filas = new Map();
  }

  // Uma coisa de cada vez por conversa (cliente, robô e atendente mexem no mesmo pedido).
  naFila(id, tarefa) {
    const proxima = (this.filas.get(id) || Promise.resolve()).then(tarefa);
    const guardada = proxima.catch(() => {});
    this.filas.set(id, guardada);
    guardada.then(() => { if (this.filas.get(id) === guardada) this.filas.delete(id); });
    return proxima;
  }

  estadoDe(conversa) { return { ...ESTADO_VAZIO(), ...conversa.estado }; }

  guardar(id, estado, mudancas = {}) {
    this.banco.mudarConversa(id, { estado, ...mudancas });
    this.avisar(id);
  }

  async dizer(id, texto, { autor = "robo", quem = null } = {}) {
    const conversa = this.banco.conversa(id);
    if (autor === "robo" && this.banco.enviadasPeloRobo(id, Date.now() - HORA) >= LIMITE_POR_HORA) {
      this.banco.mudarConversa(id, { modo: "humano", pausado_ate: null, atencao: "Muitas mensagens seguidas: o robô parou" });
      this.avisar(id);
      return;
    }
    const externoId = await this.enviar(conversa, texto);
    this.banco.gravarMensagem({ conversaId: id, externoId: externoId || null, autor, quem, texto });
    this.avisar(id);
  }

  // ---------- chegou mensagem ----------

  // audio: função que baixa o arquivo (só é chamada se for mesmo transcrever)
  async receber({ id, canal, nome, telefone, externoId, tipo, texto = "", audio, atrasada = false }) {
    const conversa = this.banco.abrirConversa({ id, canal, nome, telefone });
    if (conversa.modo === "ignorar") return;
    const provisorio = tipo === "audio" ? "🎤 Transcrevendo o áudio…" : texto;
    const mensagem = this.banco.gravarMensagem({ conversaId: id, externoId, autor: "cliente", tipo, texto: provisorio, pendente: tipo === "texto" && !atrasada });
    if (mensagem === null) return;
    this.avisar(id);

    if (tipo === "audio") {
      let transcrito = "";
      try {
        this.segurar(id);
        transcrito = (await this.transcrever(await audio())).trim();
      } catch (erro) {
        this.registrar.error(`Áudio não transcrito: ${erro.message}`);
      } finally {
        this.soltar(id);
      }
      this.banco.mudarTexto(mensagem, transcrito || "🎤 Áudio que não consegui entender");
      this.avisar(id);
      if (!transcrito) {
        this.banco.mudarConversa(id, { atencao: "Áudio que o robô não entendeu" });
        if (this.roboPode(id) && !atrasada) await this.naFila(id, () => this.naoEntendi(id, this.estadoDe(this.banco.conversa(id)), "Não consegui entender o áudio 😕 Pode mandar de novo ou escrever a lista?"));
        return;
      }
      if (!atrasada) this.banco.sql("UPDATE mensagens SET pendente = 1 WHERE id = ?").run(mensagem);
    }

    if (atrasada) {
      this.banco.mudarConversa(id, { atencao: "Mensagem de quando o robô estava desligado" });
      this.avisar(id);
      return;
    }
    if (tipo === "outro") {
      this.banco.mudarConversa(id, { atencao: `Mandou ${texto.toLowerCase()}` });
      this.avisar(id);
      if (this.roboPode(id)) await this.naFila(id, () => this.dizer(id, "Recebi! Eu só leio texto e áudio, então já chamei alguém da loja para ver. Se for uma lista, pode escrever ou mandar um áudio que eu já monto o pedido."));
      return;
    }
    this.agendar(id);
  }

  // áudio sendo transcrito: não responde às outras mensagens antes de saber o que ele diz
  segurar(id) { this.transcrevendo = this.transcrevendo || new Map(); this.transcrevendo.set(id, (this.transcrevendo.get(id) || 0) + 1); }
  soltar(id) {
    const n = this.transcrevendo.get(id) - 1;
    if (n) this.transcrevendo.set(id, n); else this.transcrevendo.delete(id);
    if (!n && this.banco.pendentes(id).length) this.agendar(id);
  }

  agendar(id) {
    clearTimeout(this.esperas.get(id));
    this.esperas.set(id, setTimeout(() => {
      this.esperas.delete(id);
      if (this.transcrevendo && this.transcrevendo.has(id)) return;   // soltar() agenda de novo
      this.naFila(id, () => this.responder(id)).catch((erro) => {
        this.registrar.error(`Erro ao responder: ${erro.message}`);
        this.banco.mudarConversa(id, { atencao: "O robô não conseguiu responder" });
        this.avisar(id);
      });
    }, this.opcoes().esperaSegundos * 1000));
  }

  // o programa fechou antes de responder: responde agora o que chegou nos últimos 30 minutos
  retomar() {
    this.vendas.registrarParadas();
    this.relogio = setInterval(() => this.vendas.registrarParadas(), HORA);
    this.relogio.unref();
    for (const id of this.banco.conversasComPendentes(Date.now() - HORA / 2)) this.agendar(id);
  }

  roboPode(id) {
    const conversa = this.banco.conversa(id);
    if (!this.opcoes().roboLigado || conversa.modo === "ignorar") return false;
    if (conversa.modo !== "humano") return true;
    if (conversa.pausado_ate && conversa.pausado_ate < Date.now()) {
      this.banco.mudarConversa(id, { modo: "robo", pausado_ate: null });
      return true;
    }
    return false;
  }

  async responder(id) {
    const pendentes = this.banco.pendentes(id);
    if (!pendentes.length) return;
    this.banco.resolver(pendentes.map((m) => m.id));
    if (!this.roboPode(id)) {
      const c = this.banco.conversa(id);
      this.banco.mudarConversa(id, { atencao: c.atencao || "Mensagem nova" });
      this.avisar(id);
      return;
    }
    this.medirPrioridade(id, pendentes);
    await this.conduzir(id, pendentes.map((m) => m.texto).join("\n"));
  }

  // ---------- prioridade: o robô e o cliente estão se entendendo? ----------

  // o robô já escreveu para ele e a resposta veio falada, de quem nunca escreveu: talvez não consiga ler
  medirPrioridade(id, pendentes) {
    const { prioridade, estado } = this.banco.conversa(id);
    const respondeu = (estado.etapa || "livre") !== "livre";
    if (prioridade === "verde" && respondeu && pendentes.every((m) => m.tipo === "audio") && this.banco.soAudio(id)) this.banco.mudarConversa(id, { prioridade: "amarela", atencao: "Só responde por áudio" });
    else if (prioridade === "amarela" && pendentes.some((m) => m.tipo === "texto")) this.banco.mudarConversa(id, { prioridade: "verde", atencao: null });
  }

  // Uma chance de repetir. Na segunda seguida sem entender, para de insistir e chama uma pessoa com prioridade alta.
  naoEntendi(id, estado, texto) {
    estado.tentativas += 1;
    if (estado.tentativas >= 2) {
      this.banco.mudarConversa(id, { prioridade: "vermelha" });
      return this.chamarPessoa(id, estado, `Incapacidade de entendimento: ${this.banco.soAudio(id) ? "provavelmente não sabe ler" : "o robô e o cliente não se entendem"}`, "Já chamei uma pessoa da loja para te atender. 🙂");
    }
    this.guardar(id, estado);
    return this.dizer(id, texto);
  }

  // ---------- decide o que fazer ----------

  async conduzir(id, dito) {
    const conversa = this.banco.conversa(id);
    const estado = this.estadoDe(conversa);
    const vendoLista = RESPONDEU.includes(estado.etapa);
    let texto = dito;
    // "um", "opção dois" (falado) no lugar do número; "não, falta mais 2 fardos de Skol" → "2 fardos de Skol"
    if (!["livre", "quantidade"].includes(estado.etapa)) texto = NUMERO_FALADO[simples(texto).replace(/^(?:o |a |e )?(?:numero |opcao )?/, "")] || texto;
    if (vendoLista) texto = texto.replace(/^\s*(?:n[ãa]o|n)\b[\s,.!]*(?=(?:ainda|falta|mais|também|tambem|coloca|bota|quero mais|adiciona|tira|troca|\d))/i, "").replace(/^\s*(?:ainda\s+)?falt(?:a|ou|am|aram)\s+(?:mais\s+)?(?=\S)/i, "");
    const cmd = comando(texto);
    const adianta = adiantou(texto);

    if (cmd === "atendente") return this.chamarPessoa(id, estado, "Pediu para falar com alguém", "Certo! Já chamei alguém da loja, é só aguardar um pouquinho. 🙂");
    // "não quero mais nada" respondendo "é só isso?" quer dizer que acabou, não que desistiu
    const acabou = ["mais", "quantidade", "embalagem"].includes(estado.etapa) && (estado.etapa === "mais" || /^nao quero mais( nada)?$/.test(simples(texto))) && (adianta.soIsso || /^(1|pronto|nao quero mais( nada)?|(pode )?fech(a|ar|ado|ou)|isso|isso mesmo|e isso|e isso ai)$/.test(simples(texto)));
    if (cmd === "cancelar" && !acabou && estado.etapa !== "aguardando") {
      if (estado.itens.length) this.vendas.registrar({ conversaId: id, vendedor: conversa.responsavel, vendeu: false, motivo: "Desistiu" });
      this.guardar(id, ESTADO_VAZIO(), { atencao: null });
      return this.dizer(id, "Tudo bem, cancelei o pedido. Quando quiser, é só mandar a lista!");
    }
    if (estado.etapa === "aguardando" || estado.etapa === "revisao") return this.depoisDoPedido(id, estado, cmd);

    if (acabou && estado.etapa !== "mais") { estado.completo = true; return this.proximo(id, estado); }
    if (estado.etapa === "duvida" && (await this.resolverDuvida(id, estado, texto))) return;
    if (estado.etapa === "quantidade" && (await this.resolverQuantidade(id, estado, texto))) return;
    if (estado.etapa === "embalagem" && (await this.resolverEmbalagem(id, estado, texto))) return;
    if (estado.etapa === "mais") {
      if (cmd === "confirmar" || (acabou && (!adianta.soIsso || !/\d/.test(adianta.resto)))) {
        if (O.precoMudou(estado.visto, O.calcular(estado.itens, this.catalogo))) return this.proximo(id, estado, "Os valores foram atualizados desde a última lista. Dê uma olhada:");
        this.adiantar(estado, adianta);
        estado.completo = estado.aceito = true;
        return this.proximo(id, estado);
      }
      if (cmd === "negar" || /^(2|quero|quero mais( coisas?)?|mais|tem mais|ainda (nao|tem)|falta( mais)?( coisas?)?)$/.test(simples(texto))) return this.dizer(id, "Pode mandar! O que falta ou o que está errado?");
      if (cmd === "agradecer") return this.naoEntendi(id, estado, "Só para eu não errar: responda *1* se a lista está certa, ou *2* se falta alguma coisa.");
    }
    if (DADOS.includes(estado.etapa) && !this.pareceItem(texto)) {
      if (/\?/.test(texto) && (await this.tirarDuvidaNoMeio(id, estado, texto))) return;
      return this.dadosDoPedido(id, estado, texto);
    }
    if (estado.etapa === "confirmar") {
      if (cmd === "confirmar") return this.confirmar(id, estado);
      if (cmd === "negar") return this.dizer(id, "Sem problema! Me diga o que mudar. Por exemplo: \"tira a Skol\", \"mais 2 fardos de Coca 2L\", \"mudar endereço\" ou \"mudar pagamento\".");
      if (await this.mudarDados(id, estado, texto, adianta)) return;
    }
    if (cmd === "agradecer") return estado.itens.length ? undefined : this.dizer(id, "Eu que agradeço! 🙂");
    if (cmd === "saudacao") {
      if (estado.itens.length) return this.proximo(id, estado, "Olá! Vamos continuar seu pedido. 🙂");
      const cliente = this.clientes.de(conversa);
      return this.dizer(id, `Olá${cliente ? `, *${cliente.nome.split(" ")[0]}*` : ""}! Aqui é o atendimento automático do *${this.loja.nome}*. 🙂\n\nMande sua lista por *texto ou áudio*, com a quantidade e se é fardo ou unidade, que eu respondo com os valores. Para falar com uma pessoa, escreva *atendente*.`);
    }

    const lido = this.interpretador.interpretar(adianta.resto || texto, { pedido: estado.itens });
    if (lido.itens.length) {
      this.aplicar(estado, lido, conversa.comercio);
      this.adiantar(estado, adianta);
      if (vendoLista) estado.completo = estado.aceito = true;      // ele já viu a lista e disse o que mudar: não pergunta de novo
      return this.proximo(id, estado);
    }
    if (estado.itens.length && (adianta.tipo || adianta.pagamento)) { this.adiantar(estado, adianta); return this.proximo(id, estado); }
    if (adianta.endereco) {
      this.adiantar(estado, adianta);
      this.guardar(id, estado);
      return this.dizer(id, "Anotei o endereço! 📍 Agora me mande a lista: o que você quer pedir?");
    }
    return this.responderPergunta(id, estado, adianta.resto === texto ? lido : this.interpretador.interpretar(texto, { pedido: estado.itens }), conversa.comercio);
  }

  adiantar(estado, { soIsso, tipo, pagamento, endereco }) {
    if (soIsso) estado.completo = true;
    if (tipo && tipo !== estado.entrega.tipo) estado.entrega = { tipo, pagamento: estado.entrega.pagamento, troco_para_centavos: estado.entrega.troco_para_centavos };
    if (endereco) estado.entrega.endereco = endereco;
    if (pagamento) { estado.entrega.pagamento = pagamento; delete estado.entrega.troco_para_centavos; }
  }

  // item novo: nem a loja nem o cliente viram o valor desta lista ainda
  aplicar(estado, lido, comercio) {
    for (const item of lido.itens) {
      if (item.acao === "remover" || item.acao === "definir") {
        const noPedido = estado.itens.filter((i) => item.opcoes.includes(i.codigo));
        if (item.acao === "remover") { estado.itens = estado.itens.filter((i) => !item.opcoes.includes(i.codigo)); continue; }
        if (noPedido.length === 1) {
          noPedido[0].quantidade = item.quantidade;
          delete noPedido[0].semQuantidade;
          if (item.embalagem) this.embalar(noPedido[0], item.embalagem, comercio);
          continue;
        }
      }
      if (!item.certo) estado.duvidas.push(item);
      else this.somar(estado, item.opcoes[0], item, comercio);
    }
    estado.naoAchei = lido.naoAchei;
    estado.faltou = [...new Set([...estado.faltou, ...lido.naoAchei])];
    estado.comValores = false;
    estado.tentativas = 0;
  }

  somar(estado, codigo, { quantidade, quantidadeDita = true, embalagem, original }, comercio) {
    const produto = this.catalogo.produto(codigo);
    const modalidade = O.escolherModalidade(produto, embalagem, { padrao: this.loja.embalagemPadrao, comercio });
    if (!modalidade) { estado.naoAchei.push(original || produto.nome); return; }
    const item = { codigo, nome: produto.nome, modalidade, quantidade };
    if (!quantidadeDita) item.semQuantidade = true;
    if (!embalagem && this.jeitos(produto, comercio).length > 1) item.semTipo = true;
    const igual = estado.itens.find((i) => i.codigo === codigo && i.modalidade === modalidade);
    if (!igual) estado.itens.push(item);
    else if (igual.semQuantidade) Object.assign(igual, { quantidade }, quantidadeDita ? { semQuantidade: undefined } : {});
    else if (quantidadeDita) igual.quantidade = Math.min(igual.quantidade + quantidade, O.MAXIMO);
  }

  // de que jeitos este produto é vendido para este cliente: [fardo, unidade] com o preço
  jeitos(produto, comercio) {
    const nomes = ["EMBALAGEM", "UNIDADE"].map((e) => O.escolherModalidade(produto, e, { padrao: this.loja.embalagemPadrao, comercio }));
    return [...new Set(nomes)].filter(Boolean).map((m) => O.precoDe(produto, m)).filter(Boolean);
  }

  embalar(item, embalagem, comercio) {
    item.modalidade = O.escolherModalidade(this.catalogo.produto(item.codigo), embalagem, { padrao: this.loja.embalagemPadrao, comercio }) || item.modalidade;
    delete item.semTipo;
  }

  // O coração da conversa: descobre o que falta e pergunta. Sem nada faltando, manda o resumo para o cliente confirmar.
  async proximo(id, estado, aviso = "") {
    const conversa = this.banco.conversa(id);
    const opcoes = this.opcoes();
    estado.tentativas = 0;
    const perguntar = (etapa, ...partes) => {
      const texto = [aviso, etapa !== "duvida" && etapa !== "mais" ? naoAchei : "", ...partes].filter(Boolean).join("\n\n");
      if (etapa !== "duvida") estado.naoAchei = [];
      estado.etapa = etapa;
      this.guardar(id, estado);
      return this.dizer(id, texto);
    };
    const naoAchei = estado.naoAchei.length ? `⚠️ Não achei: ${estado.naoAchei.join(", ")}. Se quiser, escreva de outro jeito.` : "";

    if (estado.duvidas.length) {
      const d = estado.duvidas[0];
      if (d.opcoes.length === 1) return perguntar("duvida", `Sobre "${d.original}", você quis dizer *${this.descreverOpcao(d.opcoes[0], d, id)}*?\n\nResponda *sim* ou *não*.`);
      const lista = d.opcoes.map((c, i) => `*${i + 1}* - ${this.descreverOpcao(c, d, id)}`).join("\n");
      return perguntar("duvida", `Sobre "${d.original}", qual destes você quer?\n\n${lista}\n\nResponda com o número (ou *nenhum*).`);
    }
    if (!estado.itens.length) {
      this.guardar(id, { ...ESTADO_VAZIO() });
      return this.dizer(id, [aviso, naoAchei, "Seu pedido está vazio. O que você quer pedir?"].filter(Boolean).join("\n\n"));
    }
    const semQuantidade = estado.itens.find((i) => i.semQuantidade);
    if (semQuantidade) {
      const jeito = this.jeitos(this.catalogo.produto(semQuantidade.codigo), conversa.comercio).map((p) => p.nome.replace(/ comércio/i, ""));
      return perguntar("quantidade", `Quantos *${semQuantidade.nome}* você quer?${jeito.length > 1 ? `\n\nVendemos por ${jeito.join(" ou ").toLowerCase()}. Responda, por exemplo, *2 fardos* ou *3 unidades*.` : ""}`);
    }
    const semTipo = estado.itens.filter((i) => i.semTipo);
    if (semTipo.length) {
      const lista = semTipo.map((i) => {
        const precos = this.jeitos(this.catalogo.produto(i.codigo), conversa.comercio);
        return `• ${i.quantidade} × ${i.nome}\n   ${precos.map((p) => (opcoes.envioOrcamento === "manual" ? p.nome : `${p.nome}: ${O.reais(p.valor_centavos)}`)).join(" | ")}`;
      }).join("\n");
      return perguntar("embalagem", semTipo.length === 1 ? `É *fardo* ou *unidade*?\n\n${lista}\n\n*1* - Fardo\n*2* - Unidade`
        : `Estes são por *fardo* ou por *unidade*?\n\n${lista}\n\n*1* - Todos por fardo\n*2* - Todos por unidade\n\nSe for misturado, escreva um por linha: "fardo de ${semTipo[0].nome}".`);
    }
    if (!estado.completo) {
      const conta = O.calcular(estado.itens, this.catalogo);
      const valores = opcoes.envioOrcamento !== "manual";
      await perguntar("mais", O.textoAnotado(conta, { naoAchei: estado.naoAchei, valores }), LISTA_CERTA);
      return this.guardar(id, { ...estado, visto: valores ? O.assinatura(conta) : null });
    }

    const cadastro = this.clientes.de(conversa);
    const { entrega } = estado;
    if (this.loja.pedirEntrega && !entrega.tipo) return perguntar("entrega", "Vai ser *entrega* ou *retirada*?\n\n*1* - Entrega\n*2* - Retirar na loja");
    // o telefone vem do próprio WhatsApp; só pergunta quando ele esconde o número da pessoa
    if (this.loja.pedirEntrega && !conversa.telefone && conversa.canal !== "teste") return perguntar("telefone", "Qual é o seu *telefone com DDD*? É para a loja falar com você se precisar.");
    if (entrega.tipo === "entrega" && !entrega.endereco) {
      if (cadastro && cadastro.endereco && !estado.outroEndereco) return perguntar("endereco", `${cadastro.nome.split(" ")[0]}, a entrega é neste endereço?\n\n📍 ${cadastro.endereco}\n\n*1* - Sim, nesse mesmo\n*2* - Em outro endereço`);
      return perguntar("endereco", "Qual é o *endereço completo* da entrega? Mande rua ou quadra, número, bairro e um ponto de referência.");
    }
    // nome: o do cadastro, ou o do perfil do WhatsApp quando parece um nome. Aparece no resumo e dá para corrigir.
    if (!estado.nome) estado.nome = cadastro ? cadastro.nome : this.nomeDoPerfil(conversa);
    if (!estado.nome) return perguntar("nome", "Qual é o seu *nome*? É para colocar no pedido e já deixar seu cadastro pronto para a próxima.");
    if (this.loja.pedirEntrega && !entrega.pagamento && !estado.semPagamento) return perguntar("pagamento", "Como vai ser o pagamento?\n\n*1* - Pix\n*2* - Dinheiro (se precisar de troco, diga: \"dinheiro, troco para 100\")\n*3* - Cartão");

    if (opcoes.envioOrcamento === "manual" && !estado.comValores) {
      estado.etapa = "revisao";
      this.guardar(id, estado, { atencao: "Orçamento pronto para conferir" });
      return this.dizer(id, "Anotei tudo! 📝 A loja está conferindo os valores e já te manda o resumo para você confirmar.");
    }
    if (O.precoMudou(estado.visto, O.calcular(estado.itens, this.catalogo))) return this.mandarOrcamento(id, estado, "Os valores foram atualizados desde a última lista. Dê uma olhada:");
    return estado.aceito ? this.fecharPedido(id, estado) : this.mandarOrcamento(id, estado, aviso);
  }

  descreverOpcao(codigo, duvida, id) {
    const produto = this.catalogo.produto(codigo);
    if (!produto) return codigo;
    const modalidade = O.escolherModalidade(produto, duvida.embalagem, { padrao: this.loja.embalagemPadrao, comercio: this.banco.conversa(id).comercio });
    const preco = O.precoDe(produto, modalidade);
    return preco ? `${produto.nome} (${preco.nome}, ${O.reais(preco.valor_centavos)})` : produto.nome;
  }

  async mandarOrcamento(id, estado, aviso = "") {
    const conta = O.calcular(estado.itens, this.catalogo);
    if (conta.sairam.length) {
      estado.itens = estado.itens.filter((i) => conta.linhas.some((l) => l.codigo === i.codigo && l.modalidade === i.modalidade));
      aviso = `${aviso ? `${aviso}\n` : ""}Estes itens saíram do catálogo: ${conta.sairam.join(", ")}.`;
    }
    if (!conta.linhas.length) throw new Error("O pedido está sem itens com preço.");
    for (const i of estado.itens) { delete i.semQuantidade; delete i.semTipo; }
    const texto = O.textoOrcamento(conta, { naoAchei: estado.naoAchei, aviso, entrega: estado.entrega, nome: estado.nome, telefone: this.banco.conversa(id).telefone, taxa: this.opcoes().taxaEntregaCentavos });
    Object.assign(estado, { etapa: "confirmar", visto: O.assinatura(conta), naoAchei: [], aceito: false, comValores: true });
    // primeiro envia: se o WhatsApp falhar, o pedido continua como estava e dá para tentar de novo
    await this.dizer(id, texto);
    this.guardar(id, estado, { atencao: null });
  }

  async resolverDuvida(id, estado, texto) {
    const d = estado.duvidas[0];
    const t = simples(texto);
    const { comercio } = this.banco.conversa(id);
    let codigo = null;
    if (/^(nenhum|nenhuma|nenhum desses|nenhuma dessas|nao|n|0)$/.test(t)) {
      estado.duvidas.shift();
      await this.proximo(id, estado);
      return true;
    }
    const numero = t.match(/^(?:o |a |opcao |numero )*(\d)$/);
    if (d.opcoes.length === 1 && comando(texto) === "confirmar") [codigo] = d.opcoes;
    else if (numero) {
      codigo = d.opcoes[Number(numero[1]) - 1];
      if (!codigo) { await this.dizer(id, `Responda com um número de 1 a ${d.opcoes.length}, ou *nenhum*.`); return true; }
    } else {
      // "a de 600": procura só entre as opções mostradas
      const opcoes = d.opcoes.map((c) => this.catalogo.produto(c)).filter(Boolean);
      const [a, b] = LeitorLista.buscar(opcoes, t.replace(/^(a|o|e|quero|pode ser|essa|esse) /, ""), 2);
      if (a && a.completo && !(b && b.completo && b.nota >= a.nota - 0.001)) codigo = a.produto.codigo;
    }
    if (!codigo) return false;
    estado.duvidas.shift();
    this.somar(estado, codigo, d, comercio);
    await this.proximo(id, estado);
    return true;
  }

  async confirmar(id, estado) {
    const conta = O.calcular(estado.itens, this.catalogo);
    if (conta.sairam.length || O.assinatura(conta) !== estado.visto) {
      return this.mandarOrcamento(id, estado, "Os valores foram atualizados desde a última lista. Dê uma olhada:");
    }
    estado.completo = estado.aceito = true;
    // a loja mandou o orçamento antes de o robô saber tudo: pergunta só o que falta e fecha
    if (this.faltaDado(this.banco.conversa(id), estado)) return this.proximo(id, estado);
    return this.fecharPedido(id, estado, { jaViu: true });
  }

  faltaDado(conversa, estado) {
    const semNome = !estado.nome && !this.clientes.de(conversa);
    const semTelefone = this.loja.pedirEntrega && !conversa.telefone && conversa.canal !== "teste";
    const { tipo, endereco, pagamento } = estado.entrega;
    return semNome || semTelefone || (this.loja.pedirEntrega && (!tipo || (!pagamento && !estado.semPagamento) || (tipo === "entrega" && !endereco)));
  }

  async resolverQuantidade(id, estado, texto) {
    const item = estado.itens.find((i) => i.semQuantidade);
    const lido = item && lerQuantidade(texto);
    if (!lido) {
      if (!item || comando(texto) !== "negar") return false;
      estado.itens = estado.itens.filter((i) => i !== item);
      await this.proximo(id, estado);
      return true;
    }
    item.quantidade = lido.quantidade;
    delete item.semQuantidade;
    if (lido.embalagem) this.embalar(item, lido.embalagem, this.banco.conversa(id).comercio);
    await this.proximo(id, estado);
    return true;
  }

  async resolverEmbalagem(id, estado, texto) {
    const t = simples(texto);
    const { comercio } = this.banco.conversa(id);
    const faltam = estado.itens.filter((i) => i.semTipo);
    const dito = lerQuantidade(texto);
    if (dito && dito.embalagem) {
      // "2 fardos": com um item só, vale também a quantidade; com vários, não dá para saber de qual é
      if (faltam.length === 1) { faltam[0].quantidade = dito.quantidade; this.embalar(faltam[0], dito.embalagem, comercio); await this.proximo(id, estado); }
      else await this.naoEntendi(id, estado, `Não sei de qual item você está falando. Escreva um por linha: "fardo de ${faltam[0].nome}".`);
      return true;
    }
    const todos = /^1$/.test(t) ? "EMBALAGEM" : /^2$/.test(t) ? "UNIDADE"
      : /^(?:e |sao |quero |pode ser |por |em |no |na |todos |tudo |todas )*(?:fardos?|caixas?|packs?|unidades?|avuls[ao]s?|latas?|garrafas?)(?: mesmo)?$/.test(t) ? lerEmbalagem(t) : null;
    if (todos) faltam.forEach((i) => this.embalar(i, todos, comercio));
    else {
      const produtos = faltam.map((i) => this.catalogo.produto(i.codigo)).filter(Boolean);
      let mudou = false;
      for (const parte of dividirFala(texto)) {
        const embalagem = lerEmbalagem(parte);
        const lido = embalagem && lerItem(parte, produtos);
        const item = lido && lido.opcoes.length === 1 && faltam.find((i) => i.semTipo && i.codigo === lido.opcoes[0]);
        if (!item) continue;
        if (lido.quantidadeDita) item.quantidade = lido.quantidade;
        this.embalar(item, embalagem, comercio);
        mudou = true;
      }
      if (!mudou) return false;
    }
    await this.proximo(id, estado);
    return true;
  }

  nomeDoPerfil(conversa) {
    if (conversa.canal === "teste") return "";
    const nome = String(conversa.nome || "").replace(/[^\p{L}'. -]/gu, " ").replace(/\s+/g, " ").trim();
    return nome.length >= 3 && NOME.test(nome) ? nome : "";
  }

  // o cliente pergunta algo no meio ("vocês aceitam pix?"): responde e volta para a pergunta que estava aberta
  async tirarDuvidaNoMeio(id, estado, texto) {
    const lido = this.interpretador.interpretar(texto, { pedido: estado.itens });
    if (!lido.resposta) return false;
    await this.proximo(id, estado, lido.resposta);
    return true;
  }

  // no resumo final: "quero retirar", "mudar o endereço", "muda pra pix"
  async mudarDados(id, estado, texto, adianta) {
    const t = simples(texto);
    if (this.pareceItem(texto) || /\?/.test(texto)) return false;
    const mudou = () => { estado.completo = estado.aceito = true; };      // ele viu o resumo e disse o que mudar: vale sem perguntar de novo
    if (adianta.endereco && !adianta.resto) this.adiantar(estado, adianta);
    else if (/\bendereco\b/.test(t)) { estado.entrega = { ...estado.entrega, tipo: "entrega", endereco: "" }; estado.outroEndereco = true; }
    else if (/\b(pagamento|troco|dinheiro)\b/.test(t) && !adianta.pagamento) { delete estado.entrega.pagamento; delete estado.entrega.troco_para_centavos; delete estado.semPagamento; if (/troco|dinheiro/.test(t)) { mudou(); estado.etapa = "pagamento"; await this.dadosDoPedido(id, estado, texto); return true; } }
    else if (/\bnome\b/.test(t)) { mudou(); this.guardar(id, { ...estado, etapa: "nome" }); await this.dizer(id, "Qual é o nome certo?"); return true; }
    else if ((adianta.tipo || adianta.pagamento) && !adianta.resto.replace(/\b(muda|mudar|troca|trocar|na verdade|prefiro|agora|melhor|o|a|para|pra|por)\b/gi, "").trim()) this.adiantar(estado, adianta);
    else return false;
    mudou();
    await this.proximo(id, estado);
    return true;
  }

  pareceItem(texto) {
    if (/\b(rua|avenida|av|quadra|qd|conjunto|casa|apto|apartamento|bloco|lote|numero|bairro|cep|troco)\b/.test(simples(texto))) return false;
    const [lido] = LeitorLista.interpretar(simples(texto).replace(/^(coloca|bota|poe|adiciona|quero|mais|tambem|e) (mais )?/, ""), this.catalogo.produtos);
    return Boolean(lido && lido.quantidadeDita && lido.termo && lido.situacao === "ok");
  }

  // respostas de entrega, endereço, nome e pagamento
  async dadosDoPedido(id, estado, texto) {
    const t = simples(texto);
    const { entrega } = estado;
    if (estado.etapa === "entrega") {
      const tipo = /^2\b|retir|buscar|pegar|busco|pego/.test(t) ? "retirada" : /^1\b|entreg|delivery/.test(t) ? "entrega" : null;
      if (!tipo) return this.naoEntendi(id, estado, "Responda *1* para entrega ou *2* para retirar na loja.");
      this.adiantar(estado, { ...adiantou(texto), tipo });
      if (tipo === "retirada") delete estado.entrega.endereco;
      return this.proximo(id, estado);
    }
    if (estado.etapa === "telefone") {
      const numero = texto.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
      if (!/^[1-9]\d{9,10}$/.test(numero)) return this.naoEntendi(id, estado, "Mande o telefone com DDD, por favor. Por exemplo: 61 99999-0000.");
      const conversa = this.banco.conversa(id);
      this.banco.abrirConversa({ id, canal: conversa.canal, telefone: `55${numero}` });
      return this.proximo(id, estado);
    }
    if (estado.etapa === "endereco") {
      const cadastro = this.clientes.de(this.banco.conversa(id));
      if (cadastro && cadastro.endereco && !estado.outroEndereco) {
        if (t === "1" || comando(texto) === "confirmar" || /^(sim )?(nesse|neste|no|esse|o|e o|e no|e nesse)?( endereco)? ?mesmo( endereco)?$/.test(t)) { entrega.endereco = cadastro.endereco; return this.proximo(id, estado); }
        if (t === "2" || comando(texto) === "negar" || /^(em |no |e )*(outro|outra)( endereco| lugar)?$/.test(t)) { estado.outroEndereco = true; return this.proximo(id, estado); }
      }
      // sem número costuma faltar algo: pergunta uma vez; se o endereço for assim mesmo, aceita na segunda
      const curto = t.length < 8;
      if (curto || (!/\d/.test(t) && !/\b(sem numero|s n|sn)\b/.test(t) && !estado.enderecoSemNumero)) {
        if (!curto) estado.enderecoSemNumero = true;
        return this.naoEntendi(id, estado, "Preciso do endereço completo: rua ou quadra, *número*, bairro e um ponto de referência. Se não tiver número, mande de novo escrevendo *sem número*.");
      }
      const lido = adiantou(texto);
      if (lido.pagamento) this.adiantar(estado, { pagamento: lido.pagamento });
      entrega.endereco = (lido.endereco && !lido.resto ? lido.endereco : texto.replace(/\s+/g, " ").trim()).slice(0, 300);
      return this.proximo(id, estado);
    }
    if (estado.etapa === "nome") {
      const nome = texto.replace(/\s+/g, " ").trim().replace(/^(?:oi[, ]+)?(?:o |a )?(?:meu nome (?:é|e)|me chamo|eu sou|sou|aqui (?:é|e)|(?:é|e) no nome d[aeo]|no nome d[aeo]|(?:pode )?(?:colocar|coloca|bota)(?: no nome d[aeo])?)\s+(?:[oa] )?/i, "").replace(/[.!,]+$/, "");
      if (comando(texto) || !NOME.test(nome)) return this.naoEntendi(id, estado, "Me diga só o seu nome, por favor. Por exemplo: *Maria Souza*.");
      estado.nome = nome;
      return this.proximo(id, estado);
    }
    const pagamento = /^1\b|pix/.test(t) ? "pix" : /^2\b|dinheiro|especie|troco/.test(t) ? "dinheiro" : /^3\b|cart|credito|debito/.test(t) ? "cartao" : null;
    // não deu para saber: não insiste. O pedido vai sem a forma de pagamento e quem atender pergunta.
    if (!pagamento) { estado.semPagamento = true; return this.proximo(id, estado); }
    entrega.pagamento = pagamento;
    const troco = pagamento === "dinheiro" && LeitorLista.normalizarTexto(texto).match(/troco\D*(\d{1,6})(?:[.,](\d{2}))?/);
    if (troco) entrega.troco_para_centavos = Number(troco[1]) * 100 + Number(troco[2] || 0);
    return this.proximo(id, estado);
  }

  async fecharPedido(id, estado, { jaViu = false } = {}) {
    const conta = O.calcular(estado.itens, this.catalogo);
    const conversa = this.banco.conversa(id);
    const opcoes = this.opcoes();
    // fica cadastrado: na próxima, o robô só confere o endereço
    const cliente = this.clientes.salvar(conversa, { nome: estado.nome || undefined, endereco: estado.entrega.endereco || undefined });
    const pedido = this.banco.criarPedido({
      conversaId: id, cliente: cliente.nome || conversa.nome || conversa.telefone || "Cliente do WhatsApp", telefone: conversa.telefone,
      itens: conta.linhas, subtotal: conta.total, taxa: estado.entrega.tipo === "entrega" ? opcoes.taxaEntregaCentavos : null, entrega: estado.entrega.endereco ? { ...estado.entrega, partes: separarEndereco(estado.entrega.endereco) } : estado.entrega,
    });
    const conferir = [estado.entrega.pagamento || !this.loja.pedirEntrega ? "" : "Pergunte a forma de pagamento", estado.faltou.length ? `Não achei: ${estado.faltou.join(", ")}` : ""].filter(Boolean).join(". ");
    this.guardar(id, { ...ESTADO_VAZIO(), etapa: "aguardando", pedidoId: pedido.id }, { atencao: `Pedido para aprovar${conferir ? `. ${conferir}` : ""}` });
    if (!jaViu) return this.dizer(id, O.textoRecebido(conta, { numero: pedido.id, entrega: estado.entrega, taxa: opcoes.taxaEntregaCentavos }));
    return this.dizer(id, `Recebemos seu pedido *nº ${pedido.id}*! 🙌 Ele ainda *não está confirmado*: a loja vai conferir e já te responde por aqui.`);
  }

  depoisDoPedido(id, estado, cmd) {
    if (cmd === "agradecer" || cmd === "confirmar" || cmd === "saudacao") return undefined;
    const era = estado.etapa === "revisao" ? "Escreveu de novo antes do orçamento sair" : "Escreveu sobre o pedido em aprovação";
    this.banco.mudarConversa(id, { atencao: era });
    this.avisar(id);
    return this.dizer(id, "Anotado! Já avisei a loja, que vai te responder por aqui.");
  }

  async responderPergunta(id, estado, lido, comercio) {
    const partes = [];
    if (lido.resposta) partes.push(lido.resposta);
    const precos = [...new Set(lido.consultas)].map((c) => {
      const produto = this.catalogo.produto(c);
      const valores = ["UNIDADE_NORMAL", "EMBALAGEM_NORMAL", ...(comercio ? ["EMBALAGEM_COMERCIO", "UNIDADE_COMERCIO"] : [])]
        .map((m) => O.precoDe(produto, m)).filter(Boolean).map((p) => `${p.nome}: *${O.reais(p.valor_centavos)}*`);
      return valores.length ? `• ${produto.nome}\n   ${valores.join(" | ")}` : null;
    }).filter(Boolean);
    if (precos.length) partes.push(`${precos.join("\n")}\n\nQuer pedir? É só mandar a quantidade.`);
    if (partes.length) {
      estado.tentativas = 0;
      this.guardar(id, estado);
      return this.dizer(id, partes.join("\n\n"));
    }
    if (lido.intencao === "pedido" && lido.naoAchei.length) {
      return this.naoEntendi(id, estado, `Não achei no catálogo: ${lido.naoAchei.join(", ")}. Pode escrever de outro jeito? Se preferir, escreva *atendente*.`);
    }
    if (lido.intencao === "pergunta") {
      return this.chamarPessoa(id, estado, "O robô não soube responder", "Essa eu vou deixar para alguém da loja te responder, tá? Já avisei. 🙂");
    }
    return this.naoEntendi(id, estado, "Não entendi direito 😕 Pode mandar um item por linha? Por exemplo:\n\n2 fardos coca 2l\n3 caixas heineken 269\n\nOu escreva *atendente* para falar com uma pessoa.");
  }

  async chamarPessoa(id, estado, motivo, texto) {
    await this.dizer(id, texto);
    this.guardar(id, { ...estado, tentativas: 0 }, { ...this.pausa(), atencao: motivo });
  }

  pausa() { return { modo: "humano", pausado_ate: Date.now() + this.opcoes().pausaHoras * HORA }; }

  // ---------- o que a loja faz pelo painel ----------

  exigirConversa(id) {
    const conversa = this.banco.conversa(id);
    if (!conversa) throw new Error("Conversa não encontrada.");
    return conversa;
  }

  // alguém da loja respondeu direto pelo WhatsApp do celular
  respondidoPorFora({ id, canal, telefone, externoId, texto }) {
    const conversa = this.banco.abrirConversa({ id, canal, telefone });
    if (conversa.modo === "ignorar") return;
    if (this.banco.gravarMensagem({ conversaId: id, externoId, autor: "atendente", quem: "Celular", texto }) === null) return;
    this.banco.resolver(this.banco.pendentes(id).map((m) => m.id));
    this.banco.mudarConversa(id, { ...this.pausa(), atencao: null, nao_lidas: 0 });
    this.avisar(id);
  }

  escrever(id, texto, quem) {
    this.exigirConversa(id);
    const limpo = String(texto || "").trim().slice(0, 4000);
    if (!limpo) throw new Error("Escreva a mensagem.");
    return this.naFila(id, async () => {
      await this.dizer(id, limpo, { autor: "atendente", quem });
      this.banco.resolver(this.banco.pendentes(id).map((m) => m.id));
      this.banco.mudarConversa(id, { ...this.pausa(), atencao: null, responsavel: quem });
      this.avisar(id);
    });
  }

  mudarModo(id, modo, quem = null) {
    this.exigirConversa(id);
    if (!["robo", "humano", "ignorar"].includes(modo)) throw new Error("Modo inválido.");
    this.banco.mudarConversa(id, modo === "humano" ? { ...this.pausa(), atencao: null, responsavel: quem } : { modo, pausado_ate: null, atencao: null });
    this.avisar(id);
  }

  // terminou: guarda o resultado e devolve a conversa para o robô
  resolver(id, quem, resultado = {}) {
    const conversa = this.exigirConversa(id);
    if (this.estadoDe(conversa).etapa === "aguardando") throw new Error("Aprove ou recuse o pedido antes de concluir.");
    this.vendas.informar(id, resultado, conversa.responsavel || quem);
    this.banco.mudarConversa(id, { modo: conversa.modo === "ignorar" ? "ignorar" : "robo", pausado_ate: null, atencao: null, prioridade: "verde", nao_lidas: 0, responsavel: null, estado: ESTADO_VAZIO() });
    this.avisar(id);
  }

  marcarComercio(id, comercio) {
    this.exigirConversa(id);
    this.banco.mudarConversa(id, { comercio: Boolean(comercio) });
    this.avisar(id);
  }

  salvarItens(id, itens) {
    this.exigirConversa(id);
    if (!Array.isArray(itens) || itens.length > 200) throw new Error("Lista de itens inválida.");
    const limpos = itens.map(({ codigo, modalidade, quantidade }) => {
      const produto = this.catalogo.produto(codigo);
      if (!O.precoDe(produto, modalidade)) throw new Error(`O produto ${codigo} não está à venda desse jeito.`);
      if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > O.MAXIMO) throw new Error(`Quantidade inválida em ${produto.nome}.`);
      return { codigo, nome: produto.nome, modalidade, quantidade };
    });
    return this.naFila(id, () => {
      const estado = this.estadoDe(this.banco.conversa(id));
      if (estado.etapa === "aguardando") throw new Error("Aprove ou recuse o pedido atual antes de montar outro.");
      Object.assign(estado, { itens: limpos, duvidas: [], naoAchei: [], visto: null, aceito: false, comValores: false, etapa: limpos.length ? "revisao" : "livre" });
      this.guardar(id, estado);
    });
  }

  // manda a lista e devolve a conversa para o robô, que espera o "sim"
  enviarOrcamento(id, quem = null) {
    const { responsavel } = this.exigirConversa(id);
    return this.naFila(id, async () => {
      const estado = this.estadoDe(this.banco.conversa(id));
      if (estado.etapa === "aguardando") throw new Error("Este pedido já foi confirmado pelo cliente.");
      if (!estado.itens.length) throw new Error("O orçamento está sem itens.");
      estado.duvidas = [];
      const aviso = estado.corrigindo ? "Corrigimos o seu pedido. Este vale no lugar do anterior." : "";
      delete estado.corrigindo;
      await this.mandarOrcamento(id, estado, aviso);
      this.banco.mudarConversa(id, { modo: "robo", pausado_ate: null, responsavel: responsavel || quem });
      this.avisar(id);
    });
  }

  async decidir(pedidoId, situacao, quem, taxa, texto) {
    const pedido = this.banco.pedido(pedidoId);
    if (!pedido) throw new Error("Pedido não encontrado.");
    if (!this.banco.decidirPedido(pedidoId, situacao, quem, taxa === undefined ? pedido.taxa_centavos : taxa, this.banco.conversa(pedido.conversa_id).responsavel)) throw new Error("Este pedido já foi decidido por outra pessoa.");
    const conversa = this.banco.conversa(pedido.conversa_id);
    const vendeu = situacao === "aprovado";
    // a venda é de quem atendeu; só aprovar o que o robô fez sozinho não conta
    this.vendas.registrar({ conversaId: conversa.id, pedidoId, vendedor: conversa.responsavel, vendeu, motivo: "Pedido recusado", valor: pedido.subtotal_centavos });
    const estado = this.estadoDe(conversa);
    this.banco.mudarConversa(conversa.id, { responsavel: null, prioridade: "verde" });     // o próximo pedido pode ser de outro vendedor
    if (estado.pedidoId === pedidoId) this.guardar(pedido.conversa_id, ESTADO_VAZIO(), { atencao: null });
    try {
      await this.dizer(pedido.conversa_id, texto(this.banco.pedido(pedidoId)));
    } catch (erro) {
      this.banco.mudarConversa(pedido.conversa_id, { atencao: "Pedido decidido, mas o cliente não foi avisado" });
      this.avisar(pedido.conversa_id);
      throw new Error(`Pedido nº ${pedidoId} ${situacao}, mas não consegui avisar o cliente: ${erro.message}`);
    }
  }

  aprovar(pedidoId, { quem, taxa }) {
    if (taxa !== undefined && taxa !== null && !(Number.isInteger(taxa) && taxa >= 0 && taxa <= 100000)) throw new Error("Taxa de entrega inválida.");
    return this.decidir(pedidoId, "aprovado", quem, taxa, O.textoAprovado);
  }

  recusar(pedidoId, { quem, motivo }) {
    const porque = String(motivo || "").trim().slice(0, 300);
    return this.decidir(pedidoId, "recusado", quem, undefined, (p) => `Sobre o pedido nº ${p.id}: não vamos conseguir atender agora${porque ? `. ${porque}` : "."}`);
  }

  // O robô anotou errado: o pedido sai da lista SEM avisar o cliente e volta para a conversa, com tudo preenchido.
  // A loja corrige, manda o resumo de novo e o cliente responde SIM outra vez. Não conta como venda perdida.
  corrigir(pedidoId, { quem }) {
    const pedido = this.banco.pedido(pedidoId);
    if (!pedido) throw new Error("Pedido não encontrado.");
    return this.naFila(pedido.conversa_id, () => {
      if (!this.banco.decidirPedido(pedidoId, "cancelado", quem, pedido.taxa_centavos)) throw new Error("Este pedido já foi decidido por outra pessoa.");
      const { partes, ...entrega } = pedido.entrega;
      const itens = pedido.itens.map(({ codigo, nome, modalidade, quantidade }) => ({ codigo, nome, modalidade, quantidade }));
      this.guardar(pedido.conversa_id, { ...ESTADO_VAZIO(), etapa: "revisao", completo: true, corrigindo: pedidoId, nome: pedido.cliente, itens, entrega }, { atencao: "Corrigir o pedido e mandar de novo" });
      return { conversaId: pedido.conversa_id };
    });
  }

  parar() { clearInterval(this.relogio); for (const t of this.esperas.values()) clearTimeout(t); }
}

module.exports = { Atendimento, ESTADO_VAZIO };
