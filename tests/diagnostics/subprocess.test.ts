import { expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { createServer as createTcpServer, type Socket } from 'node:net';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
function cli(
  args: string[],
  preload?: string,
): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((ok, reject) => {
    const p = spawn(
      process.execPath,
      [
        ...(preload
          ? ['--import', `data:text/javascript,${encodeURIComponent(preload)}`]
          : []),
        resolve('dist/index.js'),
        ...args,
      ],
      { windowsHide: true },
    );
    let out = '',
      err = '';
    p.stdout.on('data', (b) => (out += b));
    p.stderr.on('data', (b) => (err += b));
    p.on('error', reject);
    p.on('exit', (code) => ok({ code, out, err }));
  });
}
it('旧 ip 命令 JSON 与0/1契约保持，预加载替身避免公网', async () => {
  const ok = await cli(
    ['ip', '--no-geo', '--json'],
    "globalThis.fetch=async()=>new Response('1.2.3.4')",
  );
  expect(ok.code).toBe(0);
  expect(JSON.parse(ok.out)).toEqual({
    ip: '1.2.3.4',
    version: 4,
    source: 'ipify',
  });
  const fail = await cli(
    ['ip', '--no-geo', '--json'],
    "globalThis.fetch=async()=>{throw new Error('fixture unavailable')}",
  );
  expect(fail.code).toBe(1);
  expect(fail.out).toBe('');
  expect(JSON.parse(fail.err).error).toContain('所有 IP 查询服务均失败');
});
it('正式入口公开四个命令，包只提供 toolkit-cli', async () => {
  const result = await cli(['--help']);
  expect(result.code).toBe(0);
  expect(result.out).toContain('Usage: toolkit-cli');
  for (const command of ['ip', 'http', 'logs', 'mysql'])
    expect(result.out).toContain(`${command} [options]`);
  expect(JSON.parse(readFileSync('package.json', 'utf8')).bin).toEqual({
    'toolkit-cli': 'dist/index.js',
  });
});
it('正式日志不初始化非法根代理，IP仍保留代理错误1', async () => {
  const file = resolve('docs/examples/diagnostics/orders.log');
  const logs = await cli([
    '--proxy',
    'not-a-url',
    'logs',
    '--file',
    file,
    '--contains',
    'O-1001',
    '--json',
  ]);
  expect(logs.code).toBe(0);
  expect(JSON.parse(logs.out).data.matchCount).toBe(2);
  const ip = await cli(
    ['--proxy', 'not-a-url', 'ip', '--no-geo', '--json'],
    "globalThis.fetch=async()=>{throw new Error('must not request')}",
  );
  expect(ip.code).toBe(1);
  expect(ip.out).toBe('');
  expect(JSON.parse(ip.err).error).toContain('无效的代理地址');
});
it('远端保持半开连接时，超时 CLI 仍必须结束进程', async () => {
  const sockets: Socket[] = [];
  const server = createTcpServer({ allowHalfOpen: true }, (socket) =>
    sockets.push(socket),
  );
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const dir = await mkdtemp(join(tmpdir(), 'toolkit-diagnostics-halfopen-'));
  try {
    const config = join(dir, 'config.json'),
      sqlFile = join(dir, 'q.sql');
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
    const result = await new Promise<{
      code: number | null;
      stderr: string;
      timedOut: boolean;
    }>((done, reject) => {
      const child = spawn(
        process.execPath,
        [
          resolve('dist/index.js'),
          'mysql',
          '--config',
          config,
          '--sql-file',
          sqlFile,
          '--timeout-ms',
          '50',
          '--json',
        ],
        {
          env: { ...process.env, TOOLKIT_DIAGNOSTICS_HANG_PASSWORD: 'unused' },
          windowsHide: true,
        },
      );
      let stderr = '',
        timedOut = false;
      child.stderr.on('data', (b) => (stderr += b));
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, 1500);
      child.on('error', reject);
      child.on('close', (code) => {
        clearTimeout(timer);
        done({ code, stderr, timedOut });
      });
    });
    expect(result.timedOut).toBe(false);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr).code).toBe('TIMEOUT');
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});
it('构建产物日志命中/未命中/缺参具有机器可读契约', async () => {
  const file = resolve('docs/examples/diagnostics/orders.log');
  const yes = await cli([
    'logs',
    '--file',
    file,
    '--contains',
    'O-1001',
    '--json',
  ]);
  expect(yes.code).toBe(0);
  expect(JSON.parse(yes.out).data.matchCount).toBe(2);
  expect(yes.err).toBe('');
  const no = await cli([
    'logs',
    '--file',
    file,
    '--contains',
    'absent',
    '--json',
  ]);
  expect(no.code).toBe(3);
  expect(JSON.parse(no.out).ok).toBe(false);
  expect(JSON.parse(no.err).code).toBe('ASSERTION_FAILED');
  const invalid = await cli(['http', '--json']);
  expect(invalid.code).toBe(2);
  expect(invalid.out).toBe('');
  expect(JSON.parse(invalid.err).code).toBe('INVALID_ARGUMENT');
});
it('构建产物 HTTP 使用订单断言，失败状态有完整 JSON', async () => {
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end('{"data":{"orderId":"O-1001","status":"PAID"}}');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const yes = await cli([
      'http',
      '--url',
      url,
      '--no-proxy',
      '--assert-file',
      resolve('docs/examples/diagnostics/http-order.json'),
      '--json',
    ]);
    expect(yes.code).toBe(0);
    expect(JSON.parse(yes.out).data.body.data.orderId).toBe('O-1001');
    const no = await cli([
      'http',
      '--url',
      url,
      '--no-proxy',
      '--expect-status',
      '201',
      '--json',
    ]);
    expect(no.code).toBe(3);
    expect(JSON.parse(no.err).code).toBe('ASSERTION_FAILED');
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
});
