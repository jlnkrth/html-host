FROM node:24-slim

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

COPY src ./src

RUN groupadd --gid 10001 htmlhost \
  && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin htmlhost \
  && mkdir -p /data \
  && chown -R htmlhost:htmlhost /app /data

USER 10001:10001

ENV NODE_ENV=production \
    PORT=3000 \
    STORAGE_DIR=/data

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

EXPOSE 3000

CMD ["node", "src/server.mjs"]
