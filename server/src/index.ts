import os from 'os';
import { PingSyncServer } from './core';

function getLanIps(): string[] {
  const result: string[] = [];
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        result.push(info.address);
      }
    }
  }
  return result;
}

async function main() {
  const port = Number(process.env.PORT || 3847);
  const host = process.env.HOST || '0.0.0.0';
  const server = new PingSyncServer();
  const started = await server.start({ host, port });

  console.log(`\n🚀 PingSync Relay Server running on ws://${started.host}:${started.port}`);
  const ips = getLanIps();
  if (ips.length > 0) {
    console.log('📡 LAN / VPN addresses:');
    for (const ip of ips) {
      console.log(`   ws://${ip}:${started.port}`);
    }
  }
  console.log(`❤️  Health check: http://localhost:${started.port}/health\n`);

  const shutdown = async () => {
    console.log('\nShutting down PingSync Relay Server...');
    await server.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start PingSync Relay Server:', err);
  process.exit(1);
});
