FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data HOST=0.0.0.0 PORT=3196
RUN install -d -o node -g node -m 0700 /data && touch /data/.volume && chown node:node /data/.volume
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --chown=node:node server.mjs model.mjs imports.mjs vk.mjs admin-auth.mjs ./
COPY --chown=node:node public ./public
USER node
EXPOSE 3196
CMD ["node", "server.mjs"]
