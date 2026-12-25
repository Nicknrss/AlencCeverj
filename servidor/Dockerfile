# Montar a partir da raiz do repositório (o docker-compose.yml já faz isso).
FROM node:22-slim
WORKDIR /app
COPY servidor/package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY servidor/iniciar.js ./
COPY programa/chatbot ./chatbot
RUN mkdir /dados && chown node:node /dados
USER node
ENV PASTA_DADOS=/dados PORTA=3210
VOLUME /dados
CMD ["node", "iniciar.js"]
