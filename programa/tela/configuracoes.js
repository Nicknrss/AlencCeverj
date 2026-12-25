"use strict";

// Aba Configurações: aparência (claro/escuro), impressão, atualizações do programa, catálogo de preços,
// loja e a ÁREA DO PROPRIETÁRIO (funcionários, Pix e token do GitHub). Cada parte é um "cartão".
// A área do proprietário fecha ao clicar em "Fechar área" ou ao sair da aba Configurações.

let estadoAtualizacao = null;

function cartao(titulo, ...conteudo) {
  return el("section", { class: "cartao" },
    el("div", { class: "cartao-titulo" }, titulo),
    el("div", { class: "cartao-corpo" }, conteudo));
}

function linhaConfig(titulo, descricao, controle) {
  return el("div", { class: "linha-config" },
    el("div", {}, el("strong", {}, titulo), descricao ? el("span", { class: "fraco" }, descricao) : null),
    controle);
}

async function abrirTelaConfiguracoes() {
  const raiz = document.getElementById("configuracoes");
  const [preferencias, admin] = await Promise.all([window.loja.obterPreferencias(), window.loja.estadoAdmin()]);
  estadoAtualizacao = await window.loja.estadoAtualizacao();
  mostrarSessao(admin.sessao);
  const dono = Boolean(admin.sessao && admin.sessao.proprietario);
  // no telefone: o tema é o do aparelho, a atualização é do computador, e só o dono muda o resto
  if (window.loja.telefone) {
    substituir(raiz, await cartaoFuncionarios(admin, preferencias), dono ? [NO_TELEFONE ? null : await cartaoImpressao(preferencias), cartaoCatalogo(preferencias), cartaoLoja(preferencias)] : null);
    return;
  }
  substituir(raiz,
    await cartaoFuncionarios(admin, preferencias),
    cartaoAparencia(preferencias),
    NO_TELEFONE ? null : await cartaoImpressao(preferencias),
    cartaoAtualizacoes(),
    cartaoCatalogo(preferencias),
    cartaoLoja(preferencias),
  );
}

// ---------- aparência ----------

function cartaoAparencia(preferencias) {
  return cartao("Aparência",
    linhaConfig("Tema", "Claro, escuro ou igual ao Windows.",
      segmentado([
        { valor: "sistema", texto: "Sistema", icone: "monitor" },
        { valor: "claro", texto: "Claro", icone: "sol" },
        { valor: "escuro", texto: "Escuro", icone: "lua" },
      ], preferencias.tema, async (tema) => {
        try {
          await window.loja.salvarPreferencias({ tema });
        } catch (erro) {
          aviso(erroDoPrograma(erro), true);
        }
      })));
}

// ---------- impressão (cupom térmico) ----------

async function cartaoImpressao(preferencias) {
  let impressoras = [];
  try { impressoras = await window.loja.listarImpressoras(); } catch { impressoras = []; }
  const selecao = el("select", { class: "campo" },
    el("option", { value: "", selected: !preferencias.impressoraCupom }, "Nenhuma (usar a impressão normal do Windows)"),
    impressoras.map((nome) => el("option", { value: nome, selected: nome === preferencias.impressoraCupom }, nome)),
    preferencias.impressoraCupom && !impressoras.includes(preferencias.impressoraCupom)
      ? el("option", { value: preferencias.impressoraCupom, selected: true }, `${preferencias.impressoraCupom} (não encontrada)`) : null);
  selecao.style.width = "320px";
  const automatico = el("input", { type: "checkbox", checked: preferencias.imprimirAoGerar });
  const salvar = async (mudancas) => {
    try {
      const salvas = await window.loja.salvarPreferencias(mudancas);
      preferenciasTela = { ...preferenciasTela, impressoraCupom: salvas.impressoraCupom, imprimirAoGerar: salvas.imprimirAoGerar };
      aviso("Impressão salva.");
    } catch (erro) {
      aviso(erroDoPrograma(erro), true);
    }
  };
  selecao.addEventListener("change", () => salvar({ impressoraCupom: selecao.value }));
  automatico.addEventListener("change", () => salvar({ imprimirAoGerar: automatico.checked }));
  return cartao("Impressão",
    linhaConfig("Impressora do cupom", "A térmica (ex.: ELGIN i9). O cupom sai com o Pix; na entrega sai a comanda e a nota.", selecao),
    el("label", { class: "interruptor" }, automatico, "Ao receber, já deixar marcado \"Imprimir a nota: Sim\""),
    el("div", { class: "linha-acoes" },
      el("button", {
        type: "button", class: "botao botao-secundario",
        onclick: async () => {
          try {
            await window.loja.imprimirTeste();
            aviso("Cupom de teste enviado. Confira os acentos e o corte.");
          } catch (erro) {
            aviso(erroDoPrograma(erro), true);
          }
        },
      }, icone("impressora"), "Imprimir cupom de teste")));
}

// ---------- atualizações do programa ----------

function cartaoAtualizacoes() {
  const caixa = el("div", { id: "caixa-atualizacao", class: "cartao-corpo" });
  desenharAtualizacao(caixa);
  return el("section", { class: "cartao" },
    el("div", { class: "cartao-titulo" }, "Atualizações do programa",
      el("span", { class: "etiqueta" }, `Versão ${estadoAtualizacao.versaoAtual}`)),
    caixa);
}

function desenharAtualizacao(caixa = document.getElementById("caixa-atualizacao")) {
  if (!caixa || !estadoAtualizacao) return;
  const e = estadoAtualizacao;
  const etiquetas = {
    desenvolvimento: ["", "Modo de desenvolvimento"],
    parado: ["", "Ainda não procurou"],
    procurando: ["alerta", "Procurando…"],
    "em-dia": ["ok", "Em dia"],
    baixando: ["alerta", `Baixando ${e.versaoNova || ""}`],
    pronta: ["destaque", `Versão ${e.versaoNova} pronta`],
    erro: ["perigo", "Erro"],
  };
  const [cor, texto] = etiquetas[e.situacao] || ["", e.situacao];
  substituir(caixa,
    linhaConfig("Procurar versão nova no GitHub",
      `Procura sozinho sempre que o programa abre.${e.conferidoEm ? ` Última vez: ${formatarData(e.conferidoEm)}.` : ""}`,
      el("span", { class: `etiqueta ${cor}` }, texto)),
    e.mensagem ? el("p", { class: "fraco pequeno" }, e.mensagem) : null,
    e.situacao === "baixando" ? progresso(e.progresso) : null,
    el("div", { class: "linha-acoes" },
      e.situacao === "pronta"
        ? el("button", { type: "button", class: "botao botao-principal", onclick: () => window.loja.instalarAtualizacao() }, icone("atualizar"), "Reiniciar e atualizar")
        : el("button", {
          type: "button", class: "botao botao-secundario",
          disabled: ["procurando", "baixando", "desenvolvimento"].includes(e.situacao),
          onclick: async () => { estadoAtualizacao = await window.loja.procurarAtualizacao(); desenharAtualizacao(); },
        }, icone("atualizar"), "Procurar agora")),
  );
}

function progresso(porcento) {
  const barra = el("div");
  barra.style.width = `${porcento}%`;
  return el("div", { class: "barra-progresso" }, barra);
}

// chamado pelo inicio.js sempre que o estado da atualização muda
function aoMudarAtualizacao(estado) {
  estadoAtualizacao = estado;
  desenharAtualizacao();
  const pronta = estado.situacao === "pronta";
  document.getElementById("ponto-atualizacao").hidden = !pronta;
  document.getElementById("faixa-atualizacao").hidden = !pronta;
  if (pronta) document.getElementById("faixa-texto").textContent = `A versão ${estado.versaoNova} do programa está pronta.`;
}

// ---------- catálogo de preços ----------

function cartaoCatalogo(preferencias) {
  const situacao = el("p", { id: "config-estado-catalogo", class: "fraco pequeno" });
  const intervalo = el("select", { class: "campo" },
    [1, 2, 5, 10, 15, 30, 60].map((m) => el("option", { value: m, selected: m === preferencias.intervaloMinutos }, m === 1 ? "1 minuto" : `${m} minutos`)));
  intervalo.style.width = "150px";
  intervalo.addEventListener("change", async () => {
    try {
      await window.loja.salvarPreferencias({ intervaloMinutos: Number(intervalo.value) });
      aviso("Intervalo salvo.");
    } catch (erro) {
      aviso(erroDoPrograma(erro), true);
    }
  });
  const corpo = cartao("Catálogo de preços",
    linhaConfig("Conferir os preços no GitHub a cada", "O programa confere sozinho e só baixa quando algo mudou.", intervalo),
    situacao,
    el("div", { class: "linha-acoes" },
      el("button", { type: "button", class: "botao botao-secundario", onclick: conferirAgora }, icone("atualizar"), "Conferir os preços agora")));
  if (ultimoEstadoCatalogo) aoMudarEstadoCatalogo(ultimoEstadoCatalogo, situacao);
  return corpo;
}

// chamado pelo consulta.js sempre que o estado do catálogo muda
function aoMudarEstadoCatalogo(estado, caixa = document.getElementById("config-estado-catalogo")) {
  if (!caixa) return;
  const versao = estado.versao && estado.versao.atualizado_em
    ? `Catálogo de ${formatarData(estado.versao.atualizado_em)} · ${plural(estado.totalProdutos, "produto", "produtos")}`
    : "Sem catálogo";
  caixa.textContent = `${versao}${estado.conferidoEm ? ` · conferido às ${formatarHora(estado.conferidoEm)}` : ""}. ${estado.mensagem || ""}`;
}

// ---------- loja ----------

function cartaoLoja(preferencias) {
  const nome = el("input", { class: "campo", type: "text", maxLength: 80, value: preferencias.nomeLoja });
  const salvar = async () => {
    try {
      const salvas = await window.loja.salvarPreferencias({ nomeLoja: nome.value });
      document.getElementById("marca-loja").textContent = salvas.nomeLoja;
      aviso("Nome da loja salvo.");
    } catch (erro) {
      aviso(erroDoPrograma(erro), true);
    }
  };
  nome.addEventListener("keydown", (evento) => { if (evento.key === "Enter") salvar(); });
  return cartao("Loja",
    el("div", { class: "grade" },
      rotulo("Nome no topo do PDF", nome, { classe: "c4" }),
      el("div", { class: "c2 linha-acoes" }, el("button", { type: "button", class: "botao botao-secundario", onclick: salvar }, "Salvar"))),
    window.loja.telefone ? null : linhaConfig("Pasta dos PDFs", preferencias.pastaPdfs,
      el("button", { type: "button", class: "botao botao-secundario", onclick: () => window.loja.abrirPastaPdfs() }, "Abrir pasta")));
}

// ---------- funcionários (código + senha + cargo) e token do GitHub ----------

async function cartaoFuncionarios(admin, preferencias) {
  if (!admin.temProprietario) return cartaoPrimeiroProprietario(preferencias);

  const sessao = admin.sessao;
  if (!sessao || !sessao.proprietario) {
    return cartao("Funcionários",
      el("p", {}, sessao
        ? `Você entrou como ${sessao.nome} (${sessao.cargo}). Só um proprietário gerencia funcionários e o token do GitHub.`
        : "Cadastre aqui os vendedores e o código de cada um. Para abrir, use o código e a senha de um proprietário."),
      el("div", { class: "linha-acoes" },
        el("button", {
          type: "button", class: "botao botao-principal",
          onclick: async () => {
            if (sessao) { await window.loja.sair(); mostrarSessao(null); }
            if (await garantirAdmin({ permissao: "proprietario", motivo: "Para gerenciar funcionários e o token do GitHub." })) abrirTelaConfiguracoes();
          },
        }, icone("cadeado"), "Entrar como proprietário")));
  }

  const usuarios = (await window.loja.listarUsuarios())
    .sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));
  return el("div", { class: "pilha area-proprietario" },
    el("div", { class: "faixa faixa-proprietario" },
      icone("cadeado"),
      el("span", {}, el("strong", {}, "Área do proprietário aberta"), ` — ${sessao.nome} (cód. ${sessao.codigo}). Fecha sozinha ao sair de Configurações.`),
      el("button", { type: "button", class: "botao botao-secundario", onclick: fecharAreaProprietario }, "Fechar área")),
    el("section", { class: "cartao" },
      el("div", { class: "cartao-titulo" }, "Funcionários",
        el("span", { class: "fraco" }, admin.compartilhado || NO_TELEFONE ? "Os mesmos em todos os computadores e telefones da loja." : "Só neste computador. Ligue à loja para valer em todos."),
        el("div", { class: "acoes" },
          el("button", { type: "button", class: "botao botao-secundario", onclick: () => editarFuncionario(null) }, icone("mais"), "Novo funcionário"))),
      admin.trocados.length ? el("p", { class: "mensagem alerta" }, `Ao ligar à loja, estes códigos já eram de outra pessoa e mudaram: ${admin.trocados.map((t) => `${t.nome}, de ${t.de} para ${t.para}`).join("; ")}. Avise cada um.`) : null,
      el("div", { class: "tabela-rolagem" },
        el("table", { class: "tabela" },
          el("thead", {}, el("tr", {},
            el("th", {}, "Código"), el("th", {}, "Nome"), el("th", {}, "Funções"), el("th", { class: "num" }, "Desconto máximo"), el("th", {}, "Mexe em produtos"), el("th", {}))),
          el("tbody", {}, usuarios.map((u) => el("tr", {},
            el("td", {}, el("span", { class: "etiqueta" }, u.codigo)),
            el("td", {}, el("strong", {}, u.nome), u.id === sessao.id ? el("span", { class: "fraco" }, " (você)") : null),
            el("td", {}, el("div", { class: "etiquetas" }, u.cargos.map((c) => el("span", { class: `etiqueta${c === "Proprietário" ? " destaque" : ""}` }, c)))),
            el("td", { class: "num" }, `${String(u.descontoMaximo).replace(".", ",")}%`),
            el("td", {}, u.podeCadastrar ? "Sim" : el("span", { class: "fraco" }, "Não")),
            el("td", { class: "num" },
              el("button", { type: "button", class: "botao-icone", title: "Editar", onclick: () => editarFuncionario(u) }, icone("lapis")),
              el("button", {
                type: "button", class: "botao-icone perigo", title: "Apagar",
                onclick: async () => {
                  if (!(await confirmarAcao({ titulo: `Apagar ${u.nome} (código ${u.codigo})?`, descricao: "A pessoa não vai mais conseguir entrar, dar descontos nem cadastrar produtos. O código não será usado por outra pessoa automaticamente.", botao: "Apagar", perigo: true }))) return;
                  try {
                    await window.loja.removerUsuario(u.id);
                    abrirTelaConfiguracoes();
                  } catch (erro) {
                    aviso(erroDoPrograma(erro), true);
                  }
                },
              }, icone("lixeira"))),
          ))))),
    ),
    cartaoPix(preferencias),
    window.loja.telefone ? null : [cartaoNuvem(preferencias), await cartaoTelefones(), cartaoRobo(preferencias), cartaoGithub(preferencias)],
  );
}

async function fecharAreaProprietario() {
  await window.loja.sair();
  aviso("Área do proprietário fechada.");
  abrirTelaConfiguracoes();
}

function cartaoPix(preferencias) {
  const chave = el("input", { class: "campo", type: "text", maxLength: 77, value: preferencias.pix.chave, placeholder: "CNPJ, CPF, e-mail, telefone ou chave aleatória" });
  const nome = el("input", { class: "campo", type: "text", maxLength: 25, value: preferencias.pix.nome, placeholder: "Como aparece no banco" });
  const cidade = el("input", { class: "campo", type: "text", maxLength: 15, value: preferencias.pix.cidade, placeholder: "Ex.: Brasília" });
  const salvar = async () => {
    try {
      await window.loja.salvarPix({ chave: chave.value, nome: nome.value, cidade: cidade.value });
      aviso(chave.value.trim() ? "Pix salvo. Os próximos cupons saem com o QR Code." : "Pix desligado.");
    } catch (erro) {
      aviso(erroDoPrograma(erro), true);
    }
  };
  return cartao("Pix do cupom",
    el("p", {}, "O cupom e o PDF saem com um QR Code de Pix já com o valor do orçamento. Pix estático: o programa não fica sabendo quando o cliente paga."),
    el("div", { class: "grade" },
      rotulo("Chave Pix", chave, { classe: "c6" }),
      rotulo("Nome de quem recebe", nome, { classe: "c3" }),
      rotulo("Cidade", cidade, { classe: "c3" })),
    el("div", { class: "linha-acoes" },
      el("button", { type: "button", class: "botao botao-principal", onclick: salvar }, "Salvar Pix"),
      el("span", { class: "fraco pequeno" }, "Deixe a chave vazia para não imprimir Pix.")));
}

// Quem aponta a câmera para o QR Code libera o próprio telefone; depois entra com o código e a senha de sempre.
async function cartaoTelefones() {
  const corpo = el("div", { class: "cartao-corpo" });
  const mudar = (funcao) => async () => { try { const novo = await funcao(); if (novo) desenhar(novo); } catch (erro) { aviso(erroDoPrograma(erro), true); } };
  const trocar = mudar(async () => (await confirmarAcao({ titulo: "Desconectar todos os telefones?", descricao: "O QR Code atual deixa de valer. Cada pessoa precisa apontar a câmera para o novo.", botao: "Desconectar todos", perigo: true })) && window.loja.trocarConvite());
  function desenhar({ ligado, enderecos, aparelhos }) {
    if (!ligado) { substituir(corpo, el("p", {}, "Os telefones usam o computador onde o chatbot funciona. Ligue o chatbot neste computador, ou abra esta tela no computador dele.")); return; }
    substituir(corpo,
      el("p", {}, "Vendas, Caixa e Galpão também funcionam no telefone. No Wi-Fi da loja, a pessoa aponta a câmera para o QR Code e entra com o código e a senha dela. Mostre só para funcionários."),
      enderecos.length ? el("div", { class: "telefones-qr" }, enderecos.slice(0, 2).map((e) => el("figure", {}, el("img", { src: e.qr, alt: `QR Code de ${e.url}`, width: 180, height: 180 }), el("figcaption", {}, el("strong", {}, e.fora ? "De qualquer lugar" : "No Wi-Fi da loja"), el("span", { class: "fraco pequeno" }, e.url)))))
        : el("p", { class: "mensagem alerta" }, "Este computador está sem rede. Ligue no Wi-Fi ou no cabo da loja."),
      aparelhos.length ? el("div", { class: "lista-telefones" }, aparelhos.map((a) => linhaConfig(a.pessoa || "Ninguém entrou ainda", `${a.nome}, liberado em ${formatarData(a.desde)}`,
        el("button", { type: "button", class: "botao botao-secundario", onclick: mudar(() => window.loja.removerTelefone(a.id)) }, "Desconectar")))) : el("p", { class: "fraco" }, "Nenhum telefone liberado ainda."),
      aparelhos.length ? el("div", { class: "linha-acoes" }, el("button", { type: "button", class: "botao botao-perigo", onclick: trocar }, "Trocar o QR Code e desconectar todos")) : null);
  }
  desenhar(await window.loja.telefones());
  return el("section", { class: "cartao" }, el("div", { class: "cartao-titulo" }, "Telefones"), corpo);
}

function cartaoRobo(preferencias) {
  if (preferencias.chatbotAqui) {
    const desligar = async () => {
      if (!(await confirmarAcao({ titulo: "Desligar o chatbot neste computador?", descricao: "Ele para de responder no WhatsApp até ser ligado de novo. As conversas ficam guardadas.", botao: "Desligar", perigo: true }))) return;
      try {
        await window.loja.rodarChatbotAqui(false);
        aviso("Chatbot desligado neste computador.");
        abrirTelaConfiguracoes();
      } catch (erro) {
        aviso(erroDoPrograma(erro), true);
      }
    };
    return cartao("Chatbot do WhatsApp",
      el("p", {}, "O chatbot funciona neste computador e já está ligado às Vendas. Ele continua atendendo com a janela fechada."),
      el("div", { class: "linha-acoes" }, el("button", { type: "button", class: "botao botao-perigo", onclick: desligar }, "Desligar neste computador")));
  }
  const endereco = el("input", { class: "campo", type: "text", maxLength: 200, value: preferencias.robo.endereco, placeholder: "http://192.168.0.10:3210" });
  const chave = el("input", { class: "campo", type: "password", autocomplete: "off", placeholder: preferencias.robo.chaveConfigurada ? "Já configurada (deixe vazio para manter)" : "Cole a chave do painel do robô" });
  const salvar = async () => {
    try {
      const { esperando } = await window.loja.salvarRobo({ endereco: endereco.value, chave: chave.value });
      chave.value = "";
      aviso(esperando === null ? "Robô do WhatsApp desligado." : `Robô conectado. Pedidos esperando: ${esperando}.`);
    } catch (erro) {
      aviso(erroDoPrograma(erro), true);
    }
  };
  return cartao("Chatbot do WhatsApp",
    el("p", {}, "Para ligar o chatbot neste computador, use a aba Chatbot. Se ele já funciona em outro, preencha abaixo: o endereço e a chave estão em Ajustes, no painel dele."),
    el("div", { class: "grade" },
      rotulo("Endereço do robô", endereco, { classe: "c3" }),
      rotulo("Chave", chave, { classe: "c3" })),
    el("div", { class: "linha-acoes" },
      el("button", { type: "button", class: "botao botao-principal", onclick: salvar }, "Salvar e testar"),
      el("span", { class: "fraco pequeno" }, "Deixe o endereço vazio para desligar.")));
}

function cartaoNuvem(preferencias) {
  const { nuvemConfigurada: ligada, nuvem, repositorioDados } = preferencias;
  const fazer = (funcao, texto) => async () => { try { await funcao(); aviso(texto); } catch (erro) { aviso(erroDoPrograma(erro), true); } abrirTelaConfiguracoes(); };
  const desligar = async () => {
    if (await confirmarAcao({ titulo: "Desligar este computador do GitHub?", descricao: "Os funcionários continuam aqui, mas as mudanças não chegam mais aos outros computadores.", botao: "Desligar", perigo: true })) await fazer(window.loja.desligarNuvem, "Computador desligado do GitHub.")();
  };
  return el("section", { class: "cartao" },
    el("div", { class: "cartao-titulo" }, "Loja e casa pelo GitHub", el("span", { class: `etiqueta ${ligada ? "ok" : "alerta"}` }, ligada ? "Ligado" : "Desligado")),
    el("div", { class: "cartao-corpo" },
      el("p", {}, "Funcionário cadastrado em um computador vale em todos os que estiverem ligados. Os relatórios do dia, enviados pelo computador do chatbot, aparecem na Área do dono de qualquer lugar."),
      el("p", { class: "fraco pequeno" }, `Os dados ficam em ${repositorioDados}, um repositório privado do GitHub.`),
      ligada && nuvem.erro ? el("p", { class: "mensagem alerta" }, nuvem.erro) : null,
      el("div", { class: "linha-acoes" },
        el("button", { type: "button", class: `botao ${ligada ? "botao-secundario" : "botao-principal"}`, onclick: () => ligarPeloGithub(preferencias) }, ligada ? "Trocar o token" : "Ligar pelo GitHub"),
        ligada && nuvem.outroManda ? el("button", { type: "button", class: "botao botao-secundario", onclick: fazer(window.loja.assumirRelatorios, "Agora este computador envia os relatórios da loja.") }, "Enviar os relatórios por este computador") : null,
        ligada ? el("button", { type: "button", class: "botao botao-perigo", onclick: desligar }, "Desligar") : null)));
}

function cartaoPrimeiroProprietario(preferencias) {
  const codigo = el("input", { class: "campo", type: "text", maxLength: 10, value: "001" });
  const nome = el("input", { class: "campo", type: "text", maxLength: 60, placeholder: "Ex.: Alencar" });
  const senha = el("input", { class: "campo", type: "password", autocomplete: "new-password" });
  const repetir = el("input", { class: "campo", type: "password", autocomplete: "new-password" });
  codigo.addEventListener("input", () => { codigo.value = codigo.value.toUpperCase(); });
  const mensagem = el("div", { class: "mensagem erro", hidden: true });
  const criar = async () => {
    mensagem.hidden = true;
    try {
      if (senha.value !== repetir.value) throw new Error("As duas senhas não são iguais.");
      const sessao = await window.loja.criarProprietario({ codigo: codigo.value, nome: nome.value, senha: senha.value });
      mostrarSessao(sessao);
      aviso("Proprietário cadastrado.");
      abrirTelaConfiguracoes();
    } catch (erro) {
      mensagem.textContent = erroDoPrograma(erro);
      mensagem.hidden = false;
    }
  };
  return cartao("Cadastrar o primeiro proprietário",
    el("p", {}, el("strong", {}, "Ainda não há ninguém cadastrado neste computador. "), "Escolha um código e uma senha: é com eles que você entra na Área do dono. O proprietário cadastra os funcionários (cada um com o seu código), decide quem pode dar desconto e cadastrar produtos, e configura o token do GitHub. Depois dá para cadastrar outros proprietários."),
    el("div", { class: "grade" },
      rotulo("Código", codigo, { classe: "c1", obrigatorio: true }),
      rotulo("Nome", nome, { classe: "c5", obrigatorio: true }),
      rotulo("Senha", senha, { classe: "c3", obrigatorio: true, dica: "Pelo menos 4 caracteres." }),
      rotulo("Repita a senha", repetir, { classe: "c3", obrigatorio: true })),
    mensagem,
    el("div", { class: "linha-acoes" }, el("button", { type: "button", class: "botao botao-principal", onclick: criar }, icone("cadeado"), "Cadastrar proprietário"),
      NO_TELEFONE ? null : [el("button", { type: "button", class: "botao botao-secundario", onclick: () => ligarPeloGithub(preferencias) }, "Ligar à loja pelo GitHub"),
        el("button", { type: "button", class: "botao botao-secundario", onclick: usarChatbotDeOutro }, "A loja já usa em outro computador")]));
}

async function editarFuncionario(usuario) {
  const novo = !usuario;
  let extras;
  try {
    extras = await window.loja.dadosParaCadastro();
  } catch (erro) {
    aviso(erroDoPrograma(erro), true);
    return;
  }
  const codigo = el("input", { class: "campo", type: "text", maxLength: 10, value: novo ? extras.proximoCodigo : usuario.codigo });
  codigo.addEventListener("input", () => { codigo.value = codigo.value.toUpperCase(); });
  const nome = el("input", { class: "campo", type: "text", maxLength: 60, value: novo ? "" : usuario.nome });
  // uma pessoa pode ter várias funções
  const atuais = novo ? ["Vendedor"] : usuario.cargos;
  const marcas = extras.cargos.map((c) => el("input", { type: "checkbox", value: c, checked: atuais.includes(c) }));
  const outra = el("input", { class: "campo", type: "text", maxLength: 40, placeholder: "Ex.: Entregador" });
  const escolhidas = () => [...marcas.filter((m) => m.checked).map((m) => m.value), outra.value.trim()].filter(Boolean);
  const senha = el("input", { class: "campo", type: "password", autocomplete: "new-password", placeholder: novo || !usuario.temSenha ? "" : "Deixe vazio para manter a atual" });
  const repetir = el("input", { class: "campo", type: "password", autocomplete: "new-password" });
  const limite = el("input", { class: "campo campo-dinheiro", type: "text", inputMode: "decimal", value: novo ? "0" : String(usuario.descontoMaximo).replace(".", ",") });
  const permissoes = el("div", { class: "c6 mensagem info" });
  const pedeSenha = novo || !usuario.temSenha;
  const camposSenha = [rotulo(pedeSenha ? "Senha" : "Senha nova", senha, { classe: "c3", obrigatorio: pedeSenha, dica: "Pelo menos 4 caracteres." }), rotulo("Repita a senha", repetir, { classe: "c3", obrigatorio: pedeSenha })];

  // o que as funções marcadas podem, juntas (igual às tabelas do seguranca.js)
  const atualizar = () => {
    const tem = (...nomes) => escolhidas().some((c) => nomes.includes(normalizar(c)));
    const p = tem("proprietario");
    limite.readOnly = p;
    if (p) limite.value = "100";
    const vende = escolhidas().some((c) => !["caixa", "galpao"].includes(normalizar(c)));
    const partes = [vende ? "Vendas" : "", vende || tem("caixa") ? "Caixa" : "", tem("galpao") ? "Galpão" : ""].filter(Boolean);
    permissoes.textContent = !escolhidas().length ? "Marque pelo menos uma função."
      : p ? "Abre tudo: qualquer desconto, produtos, estoque, funcionários, Pix e a Área do dono."
        : tem("administrativo") ? "Abre tudo, menos a Área do dono. Cadastra produtos e autoriza cancelamentos e descontos até o limite acima."
          : tem("gerente") ? "Abre tudo, menos a Área do dono. Autoriza cancelamentos e descontos até o limite acima. Não cadastra produtos."
            : `Abre: ${partes.join(", ")}.${partes.length > 1 ? " Usa uma parte de cada vez e troca pelo início, sem pôr a senha de novo." : ""}${vende ? " Dá desconto sozinho até o limite acima." : ""}`;
  };
  for (const campo of [...marcas, outra]) campo.addEventListener("input", atualizar);

  abrirModal({
    titulo: novo ? "Novo funcionário" : `Editar ${usuario.nome}`,
    descricao: "O código é o usuário. Com ele e a senha, a pessoa entra no programa.",
    corpo: el("div", { class: "formulario" },
      el("div", { class: "grade" },
        rotulo("Código", codigo, { classe: "c2", obrigatorio: true, dica: novo ? "Sugerido; pode trocar." : "Só o proprietário muda." }),
        rotulo("Nome", nome, { classe: "c4", obrigatorio: true }),
        el("fieldset", { class: "funcoes c6" }, el("legend", { class: "obrigatorio" }, "Funções"), el("div", { class: "funcoes-lista" }, marcas.map((m) => el("label", { class: "funcao" }, m, m.value))), el("span", { class: "dica" }, "Marque todas as que a pessoa faz.")),
        rotulo("Outra função", outra, { classe: "c3" }),
        rotulo("Desconto máximo (%)", limite, { classe: "c3" }),
        permissoes,
        camposSenha)),
    acoes: [
      { texto: "Cancelar" },
      {
        texto: "Salvar", principal: true, textoEsperando: "Salvando…",
        aoClicar: async (modal) => {
          if (senha.value !== repetir.value) throw new Error("As duas senhas não são iguais.");
          const descontoMaximo = lerReais(limite.value);
          if (descontoMaximo === null) throw new Error("Digite o desconto máximo (0 a 100).");
          await window.loja.salvarUsuario({
            id: novo ? undefined : usuario.id,
            codigo: codigo.value,
            nome: nome.value,
            cargos: escolhidas(),
            senha: senha.value || undefined,
            descontoMaximo,
          });
          modal.fechar();
          aviso(novo ? `Funcionário ${codigo.value.trim().toUpperCase()} cadastrado.` : "Funcionário salvo.");
          abrirTelaConfiguracoes();
        },
      },
    ],
  });
  atualizar();
}

function cartaoGithub(preferencias) {
  const token = el("input", { class: "campo", type: "password", autocomplete: "off", placeholder: preferencias.tokenConfigurado ? "Configurado — cole outro para trocar" : "github_pat_…" });
  const mensagem = el("div", { class: "mensagem", hidden: true });
  const mostrar = (texto, tipo) => { mensagem.textContent = texto; mensagem.className = `mensagem ${tipo}`; mensagem.hidden = false; };

  return el("section", { class: "cartao" },
    el("div", { class: "cartao-titulo" }, "GitHub (cadastro de produtos)",
      preferencias.tokenConfigurado ? el("span", { class: "etiqueta ok" }, "Token configurado") : el("span", { class: "etiqueta alerta" }, "Sem token")),
    el("div", { class: "cartao-corpo" },
      el("p", {}, "Ler os preços não precisa de nada. Para o programa GRAVAR produtos no GitHub, ele precisa de um token (uma senha de acesso só para este repositório). O token fica guardado criptografado pelo Windows."),
      el("p", { class: "pequeno" }, el("strong", {}, `Jeito A — pela conta dona do repositório (${preferencias.repositorio.split("/")[0]}), o mais seguro:`)),
      el("ol", { class: "passos pequeno" },
        el("li", {}, "Foto do perfil → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token."),
        el("li", {}, `Repository access: Only select repositories → ${preferencias.repositorio}.`),
        el("li", {}, "Permissions → Repository permissions → Contents: Read and write."),
        el("li", {}, "Gere, copie o token (começa com github_pat_) e cole abaixo.")),
      el("p", { class: "pequeno" }, el("strong", {}, "Jeito B — por uma conta colaboradora (o fine-grained de colaborador NÃO grava):")),
      el("ol", { class: "passos pequeno" },
        el("li", {}, "Foto do perfil → Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token (classic)."),
        el("li", {}, "Marque só a permissão public_repo. Escolha a validade."),
        el("li", {}, "Gere, copie o token (começa com ghp_) e cole abaixo.")),
      el("p", { class: "fraco pequeno" }, "\"Salvar e testar\" confere se o token consegue GRAVAR de verdade (sem mudar nada no repositório)."),
      el("div", { class: "grade" },
        rotulo("Token", token, { classe: "c4" }),
        el("div", { class: "c2 linha-acoes" },
          el("button", {
            type: "button", class: "botao botao-principal",
            onclick: async () => {
              try {
                const teste = await window.loja.definirToken(token.value);
                token.value = "";
                mostrar(`Token salvo e testado: acesso a ${teste.repositorio}.`, "ok");
                setTimeout(abrirTelaConfiguracoes, 1200);
              } catch (erro) {
                mostrar(erroDoPrograma(erro), "erro");
              }
            },
          }, "Salvar e testar"))),
      mensagem,
      preferencias.tokenConfigurado
        ? el("div", { class: "linha-acoes" },
            el("button", {
              type: "button", class: "botao botao-secundario",
              onclick: async () => {
                try {
                  const teste = await window.loja.testarGithub();
                  mostrar(`O token funciona: acesso a ${teste.repositorio}.`, "ok");
                } catch (erro) {
                  mostrar(erroDoPrograma(erro), "erro");
                }
              },
            }, "Testar token"),
            el("button", {
              type: "button", class: "botao botao-perigo",
              onclick: async () => {
                if (!(await confirmarAcao({ titulo: "Remover o token?", descricao: "O programa não vai mais conseguir cadastrar produtos até configurar outro.", botao: "Remover", perigo: true }))) return;
                await window.loja.removerToken();
                abrirTelaConfiguracoes();
              },
            }, "Remover token"))
        : null,
    ),
  );
}
