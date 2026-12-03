FROM node:22-alpine

WORKDIR /app

COPY package.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/

RUN npm install --workspace=shared --workspace=server

COPY shared ./shared
COPY server ./server

RUN npm --workspace=shared run build && npm --workspace=server run build

ENV PORT=3847
ENV HOST=0.0.0.0
EXPOSE 3847

CMD ["node", "server/dist/index.js"]
