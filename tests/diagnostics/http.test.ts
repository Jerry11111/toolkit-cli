import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, request as httpRequest, type Server } from 'node:http';
import { requestHttp } from '../../src/diagnostics/core/http';
let server: Server,
  base: string,
  requests = 0;
beforeAll(async () => {
  server = createServer((req, res) => {
    requests++;
    if (req.url === '/slow') {
      setTimeout(() => res.end('late'), 200);
      return;
    }
    if (req.url === '/large') {
      res.end('x'.repeat(2097153));
      return;
    }
    if (req.url === '/redirect') {
      res.writeHead(302, { location: '/order' });
      res.end();
      return;
    }
    res.setHeader('content-type', 'application/json');
    res.setHeader('set-cookie', 'secret=SECRET');
    if (req.url === '/bad') res.end('{bad');
    else
      res.end(JSON.stringify({ data: { orderId: 'O-1001', status: 'PAID' } }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
});
it('真实请求订单，解析 JSON 并移除敏感头', async () => {
  const result = await requestHttp({ url: `${base}/order`, proxy: false });
  expect(result.status).toBe(200);
  expect(result.body).toEqual({ data: { orderId: 'O-1001', status: 'PAID' } });
  expect(result.headers).not.toHaveProperty('set-cookie');
});
it('不跟随跳转和自动重发 POST，HEAD 为空', async () => {
  let before = requests;
  expect(
    (await requestHttp({ url: `${base}/redirect`, proxy: false })).status,
  ).toBe(302);
  expect(requests - before).toBe(1);
  before = requests;
  await requestHttp({ url: `${base}/order`, method: 'POST', proxy: false });
  expect(requests - before).toBe(1);
  expect(
    (await requestHttp({ url: `${base}/order`, method: 'HEAD', proxy: false }))
      .body,
  ).toBe(null);
});
it('超时、超限与非法 JSON 不返回部分结果', async () => {
  await expect(
    requestHttp({ url: `${base}/slow`, timeoutMs: '20', proxy: false }),
  ).rejects.toMatchObject({ code: 'TIMEOUT' });
  await expect(
    requestHttp({ url: `${base}/large`, proxy: false }),
  ).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' });
  await expect(
    requestHttp({ url: `${base}/bad`, proxy: false }),
  ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
});
it('参数预检失败不发请求，底层错误不泄露 URL', async () => {
  const before = requests;
  await expect(
    requestHttp({ url: `${base}/order`, bodyFile: 'missing', proxy: false }),
  ).rejects.toMatchObject({ exitCode: 2 });
  await expect(
    requestHttp({ url: `${base}/order`, proxy: 'socks://x' }),
  ).rejects.toMatchObject({ exitCode: 2 });
  await expect(
    requestHttp({ url: 'ftp://x', proxy: false }),
  ).rejects.toMatchObject({ exitCode: 2 });
  expect(requests).toBe(before);
  await expect(
    requestHttp({ url: 'http://127.0.0.1:1/?password=SECRET', proxy: false }),
  ).rejects.toMatchObject({ message: 'HTTP 请求失败' });
});
it('无效代理环境变量是配置错误，不是执行失败', async () => {
  vi.stubEnv('http_proxy', 'not-a-proxy');
  vi.stubEnv('https_proxy', 'not-a-proxy');
  try {
    await expect(requestHttp({ url: `${base}/order` })).rejects.toMatchObject({
      exitCode: 2,
    });
  } finally {
    vi.unstubAllEnvs();
  }
});
it('真实 HTTP 代理仅影响指定请求，no-proxy 覆盖环境', async () => {
  let forwards = 0;
  const proxy = createServer((req, res) => {
    forwards++;
    const upstream = httpRequest(
      {
        host: '127.0.0.1',
        port: (server.address() as { port: number }).port,
        path: '/order',
        method: req.method,
      },
      (response) => {
        res.writeHead(response.statusCode!, response.headers);
        response.pipe(res);
      },
    );
    upstream.on('error', () => res.destroy());
    req.pipe(upstream);
  });
  await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r));
  const proxyUrl = `http://127.0.0.1:${(proxy.address() as { port: number }).port}`;
  try {
    await requestHttp({ url: `${base}/order`, proxy: proxyUrl });
    expect(forwards).toBe(1);
    vi.stubEnv('http_proxy', proxyUrl);
    vi.stubEnv('no_proxy', '');
    vi.stubEnv('NO_PROXY', '');
    await requestHttp({ url: `${base}/order` });
    expect(forwards).toBe(2);
    await requestHttp({ url: `${base}/order`, proxy: false });
    expect(forwards).toBe(2);
  } finally {
    vi.unstubAllEnvs();
    proxy.closeAllConnections();
    await new Promise<void>((r) => proxy.close(() => r()));
  }
});
it('头文件和正文在请求前校验，认证只从显式环境变量读取', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'toolkit-diagnostics-headers-'));
  const headersFile = join(dir, 'h.json'),
    bodyFile = join(dir, 'body');
  try {
    let before = requests;
    await writeFile(
      headersFile,
      JSON.stringify({ authorization: 'bad\r\nvalue' }),
    );
    await expect(
      requestHttp({ url: `${base}/order`, headersFile, proxy: false }),
    ).rejects.toMatchObject({ exitCode: 2 });
    expect(requests).toBe(before);
    await writeFile(
      headersFile,
      JSON.stringify({ authorization: { env: 'V2_UNDEFINED_TEST_VAR' } }),
    );
    await expect(
      requestHttp({ url: `${base}/order`, headersFile, proxy: false }),
    ).rejects.toMatchObject({ exitCode: 2 });
    expect(requests).toBe(before);
    vi.stubEnv('V2_UNDEFINED_TEST_VAR', 'Bearer SECRET');
    await writeFile(bodyFile, '{"orderId":"O-1001"}');
    expect(
      (
        await requestHttp({
          url: `${base}/order`,
          method: 'POST',
          headersFile,
          bodyFile,
          proxy: false,
        })
      ).status,
    ).toBe(200);
    expect(requests - before).toBe(1);
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});
