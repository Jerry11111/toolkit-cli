import {
  Agent,
  EnvHttpProxyAgent,
  ProxyAgent,
  fetch,
  type Dispatcher,
} from 'undici';
import { resolveProxyMode } from '../../core/proxy';
import { CliError, checkAbort, deadline, invalid } from '../shared/errors';
import { fields, object } from '../shared/assertions';
import { readBoundedFile, readJsonFile, decodeUtf8 } from '../shared/files';
import { positiveInteger, RESULT_BYTES } from '../shared/limits';

export interface HttpOptions {
  url: string;
  method?: string;
  headersFile?: string;
  bodyFile?: string;
  timeoutMs?: unknown;
  proxy?: string | false;
  header?: string[];
  body?: string;
}
export interface HttpResult {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}
const privateHeaders = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'proxy-authorization',
]);
export async function requestHttp(
  options: HttpOptions,
  signal?: AbortSignal,
): Promise<HttpResult> {
  let url: URL;
  try {
    url = new URL(options.url);
  } catch {
    invalid('HTTP URL 无效');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password
  )
    invalid('仅接受不含认证信息的 HTTP/HTTPS URL');
  const method = (options.method ?? 'GET').toUpperCase();
  if (
    !['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(
      method,
    )
  )
    invalid('HTTP 方法无效');
  if (
    (options.body !== undefined || options.bodyFile) &&
    ['GET', 'HEAD'].includes(method)
  )
    invalid('GET/HEAD 不接受正文');
  const timeoutMs = positiveInteger(options.timeoutMs, 10000, 60000);
  let mode;
  try {
    mode = resolveProxyMode(options.proxy);
  } catch {
    invalid('HTTP 代理配置无效');
  }
  if (mode.mode === 'env') {
    for (const [lower, upper] of [
      ['http_proxy', 'HTTP_PROXY'],
      ['https_proxy', 'HTTPS_PROXY'],
    ]) {
      const value = process.env[lower] ?? process.env[upper];
      if (!value) continue;
      try {
        if (!['http:', 'https:'].includes(new URL(value).protocol))
          invalid('HTTP 代理环境配置无效');
      } catch {
        invalid('HTTP 代理环境配置无效');
      }
    }
  }
  const headers: Record<string, string> = Object.create(null);
  let entries: [string, unknown][] = [];
  if (options.headersFile) {
    const raw = await readJsonFile(options.headersFile);
    if (!object(raw)) invalid('HTTP 头文件无效');
    entries = Object.entries(raw);
  }
  for (const header of options.header ?? []) {
    const separator = header.indexOf(':');
    if (separator < 1) invalid('HTTP 头必须使用名称:值格式');
    entries.push([
      header.slice(0, separator),
      header.slice(separator + 1).replace(/^[ \t]+/, ''),
    ]);
  }
  for (const [name, entry] of entries) {
    let value: unknown = entry;
    if (object(entry)) {
      fields(entry, ['env']);
      if (
        typeof entry.env !== 'string' ||
        !entry.env ||
        process.env[entry.env] === undefined
      )
        invalid('HTTP 头环境变量未定义');
      value = process.env[entry.env];
    }
    if (
      !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) ||
      typeof value !== 'string' ||
      /[^\t\x20-\x7e\x80-\xff]/.test(value)
    )
      invalid('HTTP 头无效');
    if (
      [
        'host',
        'content-length',
        'transfer-encoding',
        'connection',
        'proxy-authorization',
      ].includes(name.toLowerCase())
    )
      invalid('不允许覆盖传输控制头');
    headers[name.toLowerCase()] = value;
  }
  let body: Buffer | undefined;
  if (options.bodyFile) {
    body = await readBoundedFile(options.bodyFile, 1048576, signal);
  } else if (options.body !== undefined) {
    if (Buffer.byteLength(options.body) > 1048576)
      invalid('HTTP 请求正文超出大小上限');
    body = Buffer.from(options.body);
  }
  const timer = deadline(timeoutMs, signal);
  let dispatcher: Dispatcher | undefined;
  try {
    checkAbort(timer.signal);
    dispatcher =
      mode.mode === 'explicit'
        ? new ProxyAgent(mode.url)
        : mode.mode === 'env'
          ? new EnvHttpProxyAgent()
          : new Agent();
    const response = await fetch(url, {
      method,
      headers,
      body,
      redirect: 'manual',
      dispatcher,
      signal: timer.signal,
    });
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (response.body) {
      for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > RESULT_BYTES)
          throw new CliError('LIMIT_EXCEEDED', 'HTTP 响应超出大小上限');
        chunks.push(chunk);
      }
    }
    checkAbort(timer.signal);
    const text = decodeUtf8(Buffer.concat(chunks));
    let parsed: unknown = response.body === null ? null : text;
    if (
      response.body !== null &&
      /(?:^|\/)json(?:\s*;|$)|\+json(?:\s*;|$)/i.test(
        response.headers.get('content-type') ?? '',
      )
    ) {
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new CliError('INVALID_RESPONSE', 'HTTP JSON 响应无效');
      }
    }
    const resultHeaders: Record<string, string> = Object.create(null);
    for (const [k, v] of response.headers)
      if (!privateHeaders.has(k)) resultHeaders[k] = v;
    return { status: response.status, headers: resultHeaders, body: parsed };
  } catch (e) {
    checkAbort(timer.signal);
    if (e instanceof CliError) throw e;
    throw new CliError('CONNECT_FAILED', 'HTTP 请求失败');
  } finally {
    timer.close();
    await dispatcher?.destroy();
  }
}
