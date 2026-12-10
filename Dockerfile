# PsichoGestão API — image used by DigitalOcean App Platform (service + pre-deploy migration job).
FROM node:22-bookworm-slim

ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@10.21.0 --activate

WORKDIR /app

# Dependencies first (cached layer). `postinstall` runs `prisma generate`, so the schema must be here.
COPY package.json pnpm-lock.yaml prisma.config.ts ./
COPY prisma ./prisma
RUN pnpm install --frozen-lockfile

COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN pnpm build

# Dev dependencies are kept on purpose: the migration job runs the Prisma CLI from this same image.
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
USER node
CMD ["node", "dist/main.js"]
