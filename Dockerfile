FROM node:20-slim

WORKDIR /app

COPY package.json ./
COPY client/package.json client/package-lock.json ./client/
COPY server/package.json server/package-lock.json ./server/

RUN npm --prefix client ci --include=dev && npm --prefix server ci --include=dev

COPY client ./client
COPY server ./server

RUN npm --prefix client run build && npm --prefix server run build

ENV NODE_ENV=production
ENV PORT=7860

EXPOSE 7860

CMD ["npm", "--prefix", "server", "start"]
