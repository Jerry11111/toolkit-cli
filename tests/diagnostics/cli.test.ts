import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { runCli } from '../../src/cli';
const dirs: string[] = [];
it('HTTP继承根代理，本地直连选项覆盖根配置', async () => {
  capture();
  let requests = 0;
  const server = createServer((_req, res) => {
    requests++;
    res.end('ok');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    expect(
      await runCli(['--proxy', 'not-a-url', 'http', '--url', url, '--json']),
    ).toBe(2);
    expect(requests).toBe(0);
    expect(
      await runCli([
        '--proxy',
        'not-a-url',
        'http',
        '--url',
        url,
        '--no-proxy',
        '--json',
      ]),
    ).toBe(0);
    expect(requests).toBe(1);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
});
it('SIGINT 取消真实请求并退出130，不输出半个结果', async () => {
  const { out, err } = capture();
  const server = createServer(() => {
    setTimeout(() => process.emit('SIGINT'), 10);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    expect(
      await runCli([
        'http',
        '--url',
        `http://127.0.0.1:${(server.address() as { port: number }).port}`,
        '--no-proxy',
        '--json',
      ]),
    ).toBe(130);
    expect(out).not.toHaveBeenCalled();
    expect(JSON.parse(err.mock.calls[0][0]).code).toBe('INTERRUPTED');
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
});
afterEach(async () => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});
function capture() {
  return {
    out: vi.spyOn(console, 'log').mockImplementation(() => {}),
    err: vi.spyOn(console, 'error').mockImplementation(() => {}),
  };
}
it.each([
  ['http', '--json'],
  ['unknown', '--json'],
  ['logs', '--file', 'missing', '--contains', 'a', '--unknown', '--json'],
])('解析错误只到 stderr，码2：%j', async (...args) => {
  const { out, err } = capture();
  expect(await runCli(args)).toBe(2);
  expect(out).not.toHaveBeenCalled();
  expect(JSON.parse(err.mock.calls[0][0]).code).toBe('INVALID_ARGUMENT');
});
it('日志命中和零匹配返回 0，文件读取失败返回 1', async () => {
  const d = await mkdtemp(join(tmpdir(), 'toolkit-diagnostics-cli-'));
  dirs.push(d);
  const file = join(d, 'orders.log');
  await writeFile(file, 'O-1001 PAID\n');
  const { out, err } = capture();
  expect(
    await runCli(['logs', '--file', file, '--contains', 'O-1001', '--json']),
  ).toBe(0);
  expect(JSON.parse(out.mock.calls.at(-1)![0]).data.matchCount).toBe(1);
  expect(
    await runCli(['logs', '--file', file, '--contains', 'absent', '--json']),
  ).toBe(0);
  expect(JSON.parse(out.mock.calls.at(-1)![0]).data.matchCount).toBe(0);
  expect(err).not.toHaveBeenCalled();
  out.mockClear();
  expect(
    await runCli([
      'logs',
      '--file',
      join(d, 'missing'),
      '--contains',
      'a',
      '--json',
    ]),
  ).toBe(1);
  expect(out).not.toHaveBeenCalled();
});
it('HTTP accepts inline query, headers and body and returns error statuses as data', async () => {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    res.writeHead(req.url === '/empty' ? 204 : 404, {
      'content-type': 'application/json',
    });
    res.end(JSON.stringify({
      method: req.method,
      url: req.url,
      trace: req.headers['x-trace'],
      body: Buffer.concat(chunks).toString(),
    }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const { out, err } = capture();
  try {
    const body = '{"orderId":"O-1001"}';
    expect(await runCli([
      'http', '--url', `${url}/orders?limit=1`, '--no-proxy',
      '--method', 'POST', '--header', 'Content-Type: application/json',
      '--header', 'X-Trace: one', '--body', body, '--json',
    ])).toBe(0);
    expect(JSON.parse(out.mock.calls.at(-1)![0]).data).toMatchObject({
      status: 404,
      body: { method: 'POST', url: '/orders?limit=1', trace: 'one', body },
    });
    expect(await runCli([
      'http', '--url', `${url}/empty`, '--no-proxy', '--json',
    ])).toBe(0);
    expect(JSON.parse(out.mock.calls.at(-1)![0]).data).toMatchObject({
      status: 204, body: null,
    });
    expect(err).not.toHaveBeenCalled();
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
});
