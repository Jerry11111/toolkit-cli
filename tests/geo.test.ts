import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatGeoParts, getIpGeo } from '../src/core/geo';

const jsonResponse = (body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('getIpGeo', () => {
  it('源 1（ip-api）成功返回中文归属地', async () => {
    const fetchMock = vi.fn().mockReturnValueOnce(
      jsonResponse({
        status: 'success',
        country: '中国',
        regionName: '上海',
        city: '上海',
        isp: '中国电信',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await getIpGeo('218.82.90.223');
    expect(result).toEqual({
      country: '中国',
      region: '上海',
      city: '上海',
      isp: '中国电信',
      source: 'ip-api',
    });
    expect(String(fetchMock.mock.calls[0][0])).toContain('ip-api.com');
    expect(String(fetchMock.mock.calls[0][0])).toContain('218.82.90.223');
    expect(String(fetchMock.mock.calls[0][0])).toContain('lang=zh-CN');
  });

  it('源 1 网络失败时降级到源 2（ipwho.is 字段映射）', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new Error('network error'))
        .mockReturnValueOnce(
          jsonResponse({
            success: true,
            country: 'China',
            region: 'Shanghai',
            city: 'Shanghai',
            connection: { isp: 'China Telecom' },
          }),
        ),
    );
    const result = await getIpGeo('218.82.90.223');
    expect(result).toEqual({
      country: 'China',
      region: 'Shanghai',
      city: 'Shanghai',
      isp: 'China Telecom',
      source: 'ipwho.is',
    });
  });

  it('源 1 返回 status=fail 时视同失败并降级', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockReturnValueOnce(jsonResponse({ status: 'fail', message: 'reserved range' }))
        .mockReturnValueOnce(
          jsonResponse({
            success: true,
            country: 'China',
            region: 'Shanghai',
            city: 'Shanghai',
            connection: { isp: 'China Telecom' },
          }),
        ),
    );
    const result = await getIpGeo('192.168.0.1');
    expect(result.source).toBe('ipwho.is');
  });

  it('两源全部失败时抛出错误', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network error')));
    await expect(getIpGeo('218.82.90.223')).rejects.toThrow('所有归属地查询服务均失败');
  });
});

describe('formatGeoParts', () => {
  it('相邻重复值只保留一个（直辖市 region === city）', () => {
    expect(
      formatGeoParts({
        country: '中国',
        region: '上海',
        city: '上海',
        isp: '中国电信',
        source: 'ip-api',
      }),
    ).toEqual(['中国', '上海', '中国电信']);
  });

  it('过滤空字段', () => {
    expect(
      formatGeoParts({ country: '中国', region: '', city: '北京', isp: '', source: 'ip-api' }),
    ).toEqual(['中国', '北京']);
  });
});
