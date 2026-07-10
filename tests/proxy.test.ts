import { describe, expect, it } from 'vitest';
import { formatProxyNote, resolveProxyMode, toProxyJson } from '../src/core/proxy';

describe('resolveProxyMode', () => {
  it('--proxy 显式 URL 优先于环境变量', () => {
    expect(
      resolveProxyMode('http://127.0.0.1:7890', { HTTPS_PROXY: 'http://other:1' }),
    ).toEqual({ mode: 'explicit', url: 'http://127.0.0.1:7890' });
  });

  it('--proxy 非法 URL 抛错', () => {
    expect(() => resolveProxyMode('not a url', {})).toThrow('无效的代理地址');
  });

  it('--proxy 非 http/https 协议（如 socks5）抛错', () => {
    expect(() => resolveProxyMode('socks5://127.0.0.1:1080', {})).toThrow('无效的代理地址');
  });

  it('--no-proxy 强制直连（即使环境变量存在）', () => {
    expect(
      resolveProxyMode(false, { HTTPS_PROXY: 'http://127.0.0.1:7890' }),
    ).toEqual({ mode: 'direct' });
  });

  it('无选项且无环境变量时直连', () => {
    expect(resolveProxyMode(undefined, {})).toEqual({ mode: 'direct' });
  });

  it('https_proxy 与 HTTPS_PROXY 并存时小写优先', () => {
    expect(
      resolveProxyMode(undefined, {
        https_proxy: 'http://lower:1',
        HTTPS_PROXY: 'http://upper:2',
      }),
    ).toEqual({ mode: 'env', httpsProxy: { url: 'http://lower:1', source: 'https_proxy' } });
  });

  it('仅 HTTP_PROXY 时为 env 模式但无 httpsProxy', () => {
    expect(
      resolveProxyMode(undefined, { HTTP_PROXY: 'http://127.0.0.1:7890' }),
    ).toEqual({ mode: 'env' });
  });
});

describe('formatProxyNote / toProxyJson', () => {
  it('explicit 模式：标注代理地址，source 为 --proxy', () => {
    const mode = resolveProxyMode('http://127.0.0.1:7890', {});
    expect(formatProxyNote(mode)).toBe('(经由代理 http://127.0.0.1:7890)');
    expect(toProxyJson(mode)).toEqual({
      used: true,
      url: 'http://127.0.0.1:7890',
      source: '--proxy',
    });
  });

  it('env 模式：标注生效的 HTTPS 代理变量', () => {
    const mode = resolveProxyMode(undefined, { HTTPS_PROXY: 'http://127.0.0.1:7890' });
    expect(formatProxyNote(mode)).toBe('(经由代理 http://127.0.0.1:7890)');
    expect(toProxyJson(mode)).toEqual({
      used: true,
      url: 'http://127.0.0.1:7890',
      source: 'HTTPS_PROXY',
    });
  });

  it('direct 模式：标注直连', () => {
    const mode = resolveProxyMode(false, {});
    expect(formatProxyNote(mode)).toBe('(直连)');
    expect(toProxyJson(mode)).toEqual({ used: false });
  });

  it('仅 HTTP_PROXY（env 模式无 https 代理）：主查询标注直连', () => {
    const mode = resolveProxyMode(undefined, { HTTP_PROXY: 'http://127.0.0.1:7890' });
    expect(formatProxyNote(mode)).toBe('(直连)');
    expect(toProxyJson(mode)).toEqual({ used: false });
  });
});
