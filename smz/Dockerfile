FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
ENV SMZ_DATA_DIR=/var/lib/smz
RUN install -d -o node -g node -m 0700 /var/lib/smz && touch /var/lib/smz/.volume && chown node:node /var/lib/smz/.volume
RUN apt-get update && apt-get install -y --no-install-recommends python3-reportlab fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
COPY --chown=node:node *.mjs payment-pdf.py style.css club-timer.js payment-copy.js service-components.js requests-client.js launches.js transcriber.js ./
USER node
EXPOSE 3192
CMD ["node","server.mjs"]
