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
it('日志 0/3/1 分别区分命中、断言失败和文件失败', async () => {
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
  ).toBe(3);
  expect(JSON.parse(out.mock.calls.at(-1)![0]).ok).toBe(false);
  expect(JSON.parse(err.mock.calls.at(-1)![0]).code).toBe('ASSERTION_FAILED');
  expect(
    await runCli([
      'logs',
      '--file',
      file,
      '--contains',
      'absent',
      '--min-matches',
      '0',
      '--json',
    ]),
  ).toBe(0);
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
it('业务断言和状态验证可独立失败，非法断言不发请求', async () => {
  const d = await mkdtemp(join(tmpdir(), 'toolkit-diagnostics-cli-'));
  dirs.push(d);
  const assertions = join(d, 'assert.json');
  let count = 0;
  const server = createServer((_req, res) => {
    count++;
    res.setHeader('content-type', 'application/json');
    res.end('{"data":{"status":"UNPAID"}}');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const { out } = capture();
  try {
    await writeFile(
      assertions,
      JSON.stringify({
        assertions: [{ path: '/body/data/status', op: 'eq', value: 'PAID' }],
      }),
    );
    expect(
      await runCli([
        'http',
        '--url',
        url,
        '--no-proxy',
        '--assert-file',
        assertions,
        '--json',
      ]),
    ).toBe(3);
    expect(JSON.parse(out.mock.calls.at(-1)![0]).data.body.data.status).toBe(
      'UNPAID',
    );
    expect(
      await runCli([
        'http',
        '--url',
        url,
        '--no-proxy',
        '--expect-status',
        '201',
        '--json',
      ]),
    ).toBe(3);
    await writeFile(assertions, '{"assertions":[]}');
    const before = count;
    expect(
      await runCli([
        'http',
        '--url',
        url,
        '--no-proxy',
        '--assert-file',
        assertions,
        '--json',
      ]),
    ).toBe(2);
    expect(count).toBe(before);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
});
