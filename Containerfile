FROM docker.io/library/node:24-alpine AS deps
WORKDIR /onebee
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM ghcr.io/koenkk/zigbee2mqtt:2.14.4
COPY --from=deps /onebee/node_modules /onebee/node_modules
COPY package.json automations.js /onebee/
COPY src /onebee/src
ENV ZIGBEE2MQTT_DATA=/app/data
CMD ["/sbin/tini", "--", "node", "/onebee/src/index.js"]
