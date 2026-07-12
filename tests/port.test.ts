import { describe, expect, it, vi } from 'vitest';
import { findPortListeners, killPort, parsePort, parseProtocol } from '../src/core/port';
import type { PortListener, PortPlatformAdapter, PortProtocol } from '../src/core/port-platform';

const listener = (pid: number, protocol: PortProtocol = 'tcp'): PortListener => ({
  protocol, address: '0.0.0.0', port: 8080, pid,
  processName: `proc-${pid}`, executable: `/bin/proc-${pid}`,
});

describe('端口参数', () => {
  it.each(['0', '65536', '1.5', 'abc', ''])('拒绝非法端口 %j', (value) => {
    expect(() => parsePort(value)).toThrow('端口必须是 1 到 65535 之间的整数');
  });
  it('接受有效端口', () => expect(parsePort('8080')).toBe(8080));
  it('省略协议时使用 all', () => expect(parseProtocol()).toBe('all'));
  it.each(['tcp', 'udp'] as const)('接受协议 %s', (value) => expect(parseProtocol(value)).toBe(value));
  it('拒绝非法协议', () => expect(() => parseProtocol('http')).toThrow('协议必须是 tcp 或 udp'));
});

describe('端口操作', () => {
  it('查询时向适配器透传参数', async () => {
    const adapter: PortPlatformAdapter = { findListeners: vi.fn().mockResolvedValue([listener(42)]), terminateProcess: vi.fn() };
    await expect(findPortListeners(8080, 'tcp', adapter)).resolves.toEqual([listener(42)]);
    expect(adapter.findListeners).toHaveBeenCalledWith(8080, 'tcp');
  });

  it('同一 PID 只终止一次并复查', async () => {
    const adapter: PortPlatformAdapter = {
      findListeners: vi.fn().mockResolvedValueOnce([listener(42), listener(42, 'udp')]).mockResolvedValueOnce([]),
      terminateProcess: vi.fn().mockResolvedValue(undefined),
    };
    const result = await killPort(8080, { protocol: 'all', force: false, selfPid: 999, retryDelayMs: 0 }, adapter);
    expect(adapter.terminateProcess).toHaveBeenCalledOnce();
    expect(adapter.terminateProcess).toHaveBeenCalledWith(42, false);
    expect(result.listeners).toHaveLength(2);
    expect(result.remainingListeners).toEqual([]);
    expect(result.success).toBe(true);
  });

  it('拒绝终止当前 CLI 进程', async () => {
    const adapter: PortPlatformAdapter = { findListeners: vi.fn().mockResolvedValueOnce([listener(42)]).mockResolvedValue([]), terminateProcess: vi.fn() };
    const result = await killPort(8080, { protocol: 'all', force: false, selfPid: 42, retryDelayMs: 0 }, adapter);
    expect(adapter.terminateProcess).not.toHaveBeenCalled();
    expect(result.processes[0]).toMatchObject({ pid: 42, success: false });
    expect(result.success).toBe(false);
  });

  it('没有监听者时幂等成功', async () => {
    const adapter: PortPlatformAdapter = { findListeners: vi.fn().mockResolvedValue([]), terminateProcess: vi.fn() };
    const result = await killPort(8080, { protocol: 'udp', force: true, retryDelayMs: 0 }, adapter);
    expect(result).toMatchObject({ listeners: [], processes: [], remainingListeners: [], success: true });
  });

  it('进程已经退出时视为成功', async () => {
    const error = Object.assign(new Error('gone'), { code: 'ESRCH' });
    const adapter: PortPlatformAdapter = { findListeners: vi.fn().mockResolvedValueOnce([listener(42)]).mockResolvedValue([]), terminateProcess: vi.fn().mockRejectedValue(error) };
    const result = await killPort(8080, { protocol: 'all', force: true, retryDelayMs: 0 }, adapter);
    expect(adapter.terminateProcess).toHaveBeenCalledWith(42, true);
    expect(result.processes[0].success).toBe(true);
  });

  it('终止失败或仍有监听者时整体失败', async () => {
    const adapter: PortPlatformAdapter = { findListeners: vi.fn().mockResolvedValue([listener(42)]), terminateProcess: vi.fn().mockRejectedValue(new Error('denied')) };
    const result = await killPort(8080, { protocol: 'all', force: false, maxRetries: 1, retryDelayMs: 0 }, adapter);
    expect(result.processes[0]).toMatchObject({ success: false, error: 'denied' });
    expect(result.remainingListeners).toEqual([listener(42)]);
    expect(result.success).toBe(false);
  });
});
