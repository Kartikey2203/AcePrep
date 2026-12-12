FROM node:22-bookworm-slim

# Install system Chromium, fonts, and CA certs so Puppeteer can render PDFs reliably in Linux containers.
# Using Debian's packaged Chromium pulls all required shared libraries (libnss3, libgbm1, libatk, etc.) automatically.
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    ca-certificates \
    fonts-liberation \
    dumb-init \
    && rm -rf /var/lib/apt/lists/*

# Skip Puppeteer's bundled Chrome download and point it to the system Chromium binary above
ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    NODE_ENV=production

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

# Run as non-root user 'node' to reduce blast radius alongside Chromium's --no-sandbox flag
# (--no-sandbox is required in most container runtimes that restrict unprivileged user namespaces;
#  we compensate via non-root container user, DOMPurify HTML sanitization, disabled JS, and blocked requests).
RUN chown -R node:node /app
USER node

EXPOSE 3000

CMD ["dumb-init", "node", "server.js"]
