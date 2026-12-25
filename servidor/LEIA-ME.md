# Servidor da loja na internet

Com ele, os programas dos computadores e o celular do dono não dependem da rede da loja. É o mesmo chatbot do programa, sem janela: guarda conversas, pedidos, fila do caixa e fechamentos.

1. Alugue um servidor Linux pequeno com Docker e aponte um domínio para ele.
2. Neste diretório: copie `.env.exemplo` para `.env`, ponha o domínio e rode `docker compose up -d --build`.
3. `docker compose logs loja` mostra o código do primeiro acesso. Abra `https://seu-dominio` e crie o acesso do dono.
4. No painel, em **Ajustes > Programa da loja**, copie a chave.
5. Em cada computador: **Configurações > Chatbot**, ponha `https://seu-dominio` e a chave. Desligue antes o "chatbot neste computador".

- O dono vê tudo em **Vendas > Pedidos do dia** e **Caixa**, no painel web, de qualquer lugar.
- Sem internet na loja, cada computador continua vendendo e recebendo os próprios pedidos, e manda tudo quando ela volta.
- Os dados ficam no volume `dados`. Faça cópia de segurança dele.
- O áudio do WhatsApp (Whisper) só tem instalação automática no Windows.
