# Argos em produção. Imagem mínima, sem ferramentas de compilação, rodando sem privilégios.
FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    ARGOS_PRODUCAO=1 \
    ARGOS_DADOS=/dados \
    ARGOS_PORTA=3000 \
    TZ=America/Sao_Paulo

WORKDIR /app

# Só as dependências de produção, nas versões exatas do package-lock.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY server.js ./
COPY lib ./lib
COPY comum ./comum
COPY public ./public
COPY marca ./marca
COPY scripts ./scripts

# Pasta de dados (volume) pertence ao usuário sem privilégios "node", que já vem na imagem.
RUN mkdir -p /dados && chown node:node /dados
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/saude').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "server.js"]
