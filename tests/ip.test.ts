import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPublicIp } from '../src/core/ip';

const okResponse = (body: string) =>
  Promise.resolve(new Response(body, { status: 200 }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('getPublicIp', () => {
  it('首个服务正常返回 IPv4', async () => {
    vi.stubGlobal('fetch', vi.fn().mockReturnValueOnce(okResponse('1.2.3.4\n')));
    const result = await getPublicIp();
    expect(result).toEqual({ ip: '1.2.3.4', version: 4, source: 'ipify' });
  });

  it('首个服务失败时降级到下一个服务', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new Error('network error'))
        .mockReturnValueOnce(okResponse('5.6.7.8')),
    );
    const result = await getPublicIp();
    expect(result).toEqual({ ip: '5.6.7.8', version: 4, source: 'ip.sb' });
  });

  it('服务返回非 200 状态码时视同失败并降级', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockReturnValueOnce(Promise.resolve(new Response('rate limited', { status: 429 })))
        .mockReturnValueOnce(okResponse('5.6.7.8')),
    );
    const result = await getPublicIp();
    expect(result).toEqual({ ip: '5.6.7.8', version: 4, source: 'ip.sb' });
  });

  it('服务返回非法内容（非 IP 格式）时视同失败并降级', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockReturnValueOnce(okResponse('<html>not an ip</html>'))
        .mockReturnValueOnce(okResponse('9.9.9.9')),
    );
    const result = await getPublicIp();
    expect(result).toEqual({ ip: '9.9.9.9', version: 4, source: 'ip.sb' });
  });

  it('所有服务失败时抛出错误', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network error')));
    await expect(getPublicIp()).rejects.toThrow('所有 IP 查询服务均失败');
  });

  it('ipv6 选项请求 v6 端点并按 IPv6 校验', async () => {
    const fetchMock = vi.fn().mockReturnValueOnce(okResponse('2001:db8::1'));
    vi.stubGlobal('fetch', fetchMock);
    const result = await getPublicIp({ ipv6: true });
    expect(fetchMock).toHaveBeenCalledWith('https://api6.ipify.org', expect.anything());
    expect(result).toEqual({ ip: '2001:db8::1', version: 6, source: 'ipify' });
  });
});
