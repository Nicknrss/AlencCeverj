// Cadastro de clientes: a aba Clientes e o cadastro dentro da conversa. Usa as ferramentas de app.js.
"use strict";

let clientes = [];
let procuraCliente = "";

// Abre o cadastro para criar ou mudar. salvar(dados) grava; devolve true se gravou.
function editarCliente({ titulo, cliente = {}, comTelefone = false, salvar, remover }) {
  return new Promise((resolver) => {
    let gravou = false;
    const nome = el("input", { class: "campo", maxLength: 60, autocomplete: "off", required: true, value: cliente.nome || "" });
    const fone = el("input", { class: "campo", type: "tel", inputMode: "tel", autocomplete: "off", required: comTelefone, placeholder: "61 99999-0000" });
    const endereco = el("textarea", { class: "campo", rows: 3, maxLength: 300, placeholder: "Rua ou quadra, número, bairro e ponto de referência", value: cliente.endereco || "" });
    const observacao = el("textarea", { class: "campo", rows: 2, maxLength: 300, placeholder: "Só a loja vê", value: cliente.observacao || "" });
    const erro = el("p", { class: "erro-campo", role: "alert", hidden: true });
    const gravar = el("button", { class: "botao principal" }, "Salvar");
    const janela = el("dialog", { "aria-label": titulo }, el("form", { onsubmit: async (e) => {
      e.preventDefault();
      gravar.disabled = true;
      erro.hidden = true;
      try {
        await salvar({ nome: nome.value, endereco: endereco.value, observacao: observacao.value, ...(comTelefone ? { telefone: fone.value } : {}) });
        gravou = true;
        janela.close();
      } catch (x) { erro.textContent = x.message; erro.hidden = false; } finally { gravar.disabled = false; }
    } }, el("h2", {}, titulo), rotulo("Nome", nome), comTelefone ? rotulo("Telefone com DDD", fone) : null, rotulo("Endereço de entrega", endereco), rotulo("Observação", observacao), erro,
    remover ? botao([icone("trash-2", "p"), "Apagar cadastro"], async () => {
      if (!(await perguntar({ titulo: `Apagar o cadastro de ${cliente.nome}?`, texto: "O robô vai perguntar o endereço de novo no próximo pedido. Os pedidos antigos continuam guardados.", confirmar: "Apagar", perigo: true }))) return;
      await remover();
      gravou = true;
      janela.close();
    }, "perigo vazado") : null,
    el("div", { class: "linha" }, el("button", { type: "button", class: "botao", onclick: () => janela.close() }, "Voltar"), gravar)));
    janela.addEventListener("close", () => { janela.remove(); resolver(gravou); });
    document.body.append(janela);
    janela.showModal();
  });
}

function cadastroNaConversa(c) {
  const editar = () => editarCliente({ titulo: c.cliente ? "Cadastro do cliente" : "Cadastrar cliente", cliente: c.cliente || { nome: c.nome, endereco: c.entrega.endereco }, salvar: (dados) => pedir(rota(c.id, "cliente"), dados) })
    .then(async (ok) => { if (ok) { aviso("Cadastro salvo."); await carregarConversa(); } });
  if (!c.cliente) return el("div", { class: "cadastro" }, el("p", { class: "fraco cresce" }, "Cliente novo. Ele fica cadastrado quando fechar o pedido."), botao("Cadastrar", editar));
  return el("div", { class: "cadastro" }, el("div", { class: "cresce" }, el("strong", {}, c.cliente.nome), el("p", { class: "fraco" }, c.cliente.endereco || "Sem endereço cadastrado"), c.cliente.observacao ? el("p", { class: "fraco" }, `Obs.: ${c.cliente.observacao}`) : null),
    botaoIcone("pencil", "Mudar cadastro", editar, "vazado"));
}

// o que o robô já sabe da entrega, enquanto o pedido não fecha
function linhasDeEntrega(e) {
  if (!e || !(e.tipo || e.pagamento)) return null;
  const pagamento = { pix: "Pix", dinheiro: "Dinheiro", cartao: "Cartão" }[e.pagamento];
  return el("div", { class: "detalhes" },
    e.tipo ? el("p", {}, icone(e.tipo === "entrega" ? "truck" : "store"), e.tipo === "entrega" ? e.endereco || "Entrega (falta o endereço)" : "Vai retirar na loja") : null,
    pagamento ? el("p", {}, icone("banknote"), `${pagamento}${e.troco_para_centavos ? `, troco para ${reais(e.troco_para_centavos)}` : ""}`) : null);
}

async function desenharClientes() {
  clientes = await pedir("/api/clientes");
  if (tela !== "clientes") return;
  const busca = el("input", { class: "campo", type: "search", placeholder: "Nome, telefone ou endereço", "aria-label": "Procurar cliente", autocomplete: "off", value: procuraCliente });
  const lista = el("div", { class: "lista-clientes" });
  busca.addEventListener("input", () => { procuraCliente = busca.value; mostrarClientes(lista); });
  document.getElementById("tela").replaceChildren(
    el("header", { class: "topo" }, el("h1", { class: "cresce" }, "Clientes"), botao([icone("plus", "p"), "Novo"], async () => {
      if (await editarCliente({ titulo: "Novo cliente", comTelefone: true, salvar: (dados) => pedir("/api/clientes", dados) })) { aviso("Cliente cadastrado."); await desenharClientes(); }
    }, "principal")),
    clientes.length ? el("div", { class: "pagina" }, el("div", { class: "busca" }, icone("search"), busca), lista)
      : el("div", { class: "vazio" }, icone("contact-round"), el("h2", {}, "Nenhum cliente cadastrado"), el("p", {}, "Quem fecha pedido pelo WhatsApp entra aqui sozinho. Você também pode cadastrar um cliente antes do primeiro pedido.")));
  if (clientes.length) mostrarClientes(lista);
}

function mostrarClientes(lista) {
  const texto = simples(procuraCliente.trim());
  const numeros = procuraCliente.replace(/\D/g, "");
  const achados = clientes.filter((c) => !texto || simples(`${c.nome} ${c.endereco}`).includes(texto) || (numeros.length > 2 && c.telefone.includes(numeros)));
  lista.replaceChildren(...achados.slice(0, 200).map((c) => el("div", { class: "cliente" },
    el("button", { type: "button", class: "lista-item", onclick: () => tentar(async () => {
      const caminho = `/api/clientes/${encodeURIComponent(c.chave)}`;
      if (await editarCliente({ titulo: "Cadastro do cliente", cliente: c, salvar: (dados) => pedir(`${caminho}/mudar`, dados), remover: eu.papel === "dono" ? () => pedir(`${caminho}/remover`, {}) : null })) { aviso("Cadastro atualizado."); await desenharClientes(); }
    }) }, el("span", { class: "meio" }, el("strong", {}, c.nome), el("span", { class: "fraco previa" }, c.endereco || "Sem endereço"),
      el("span", { class: "fraco" }, [telefone(c.telefone), c.pedidos ? `${contagem(c.pedidos, "pedido", "pedidos")}, último em ${new Date(c.ultimoPedido).toLocaleDateString("pt-BR")}` : "nenhum pedido aprovado"].filter(Boolean).join(" · ")))),
    ligar(c.telefone, c.nome))));
  if (!achados.length) lista.append(el("p", { class: "fraco" }, "Nenhum cliente encontrado."));
}
