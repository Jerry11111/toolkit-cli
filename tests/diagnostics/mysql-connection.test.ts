import { afterEach, expect, it } from 'vitest';
import { createServer, type Server, type Socket } from 'node:net';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { queryMysql } from '../../src/diagnostics/core/mysql';
const dirs: string[] = [];
const servers: Server[] = [];
const sockets: Socket[] = [];
afterEach(async () => {
  for (const s of sockets.splice(0)) s.destroy();
  for (const s of servers.splice(0))
    await new Promise<void>((r) => s.close(() => r()));
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
  delete process.env.TOOLKIT_DIAGNOSTICS_HANG_PASSWORD;
});
it('真实 TCP 握手挂起时总超时仍能结束并关闭连接', async () => {
  const server = createServer((s) => sockets.push(s));
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const d = await mkdtemp(join(tmpdir(), 'toolkit-diagnostics-hang-'));
  dirs.push(d);
  process.env.TOOLKIT_DIAGNOSTICS_HANG_PASSWORD = 'unused';
  const config = join(d, 'config.json'),
    sqlFile = join(d, 'q.sql');
  await writeFile(
    config,
    JSON.stringify({
      host: '127.0.0.1',
      port: (server.address() as { port: number }).port,
      database: 'test',
      user: 'ro',
      passwordEnv: 'TOOLKIT_DIAGNOSTICS_HANG_PASSWORD',
      tls: false,
    }),
  );
  await writeFile(sqlFile, 'SELECT id FROM orders');
  let timer: ReturnType<typeof setTimeout> | undefined;
  const result = await Promise.race([
    queryMysql({ config, sqlFile, timeoutMs: '20' }).then(
      () => 'unexpected success',
      (e) => e.code,
    ),
    new Promise((r) => {
      timer = setTimeout(() => r('HUNG'), 500);
    }),
  ]);
  clearTimeout(timer);
  expect(result).toBe('TIMEOUT');
});
