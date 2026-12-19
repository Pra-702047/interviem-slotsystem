import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { prisma, pool } from "./lib/prisma.js";
import { logInfo } from "./lib/logger.js";

const { app } = createApp();

const server = app.listen(env.PORT, () => {
  logInfo(`Interview Scheduling API listening on http://localhost:${env.PORT}`, {
    port: env.PORT,
    docs: `http://localhost:${env.PORT}/api-docs`,
  });
});

async function shutdown(signal: string): Promise<void> {
  logInfo(`Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    await prisma.$disconnect();
    await pool.end();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
