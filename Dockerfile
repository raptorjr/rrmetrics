FROM node:22-alpine

RUN apk add --no-cache python3 make g++ libstdc++

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=8459
ENV DATA_DIR=/app/data

EXPOSE 8459

# Icon and WebUI entry in Unraid's Docker list. Other systems ignore them.
LABEL net.unraid.docker.webui="http://[IP]:[PORT:8459]/" \
      net.unraid.docker.icon="https://raw.githubusercontent.com/raptorjr/rrmetrics/development/public/assets/img/icon-512.png"

CMD ["npm", "start"]
