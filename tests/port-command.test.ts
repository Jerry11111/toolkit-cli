import { afterEach, describe, expect, it, vi } from 'vitest';
import { Command } from 'commander';
import { formatTable, registerPortCommand } from '../src/commands/port';
import type { PortPlatformAdapter } from '../src/core/port-platform';

afterEach(() => { vi.restoreAllMocks(); process.exitCode = undefined; });
const item = { protocol: 'tcp' as const, address: '0.0.0.0', port: 8080, pid: 42, processName: 'node', executable: '/bin/node' };
const program = (adapter: PortPlatformAdapter) => { const p = new Command(); p.exitOverride(); registerPortCommand(p, adapter); return p; };

describe('port 命令', () => {
  it('格式化等宽表格', () => expect(formatTable(['PID', 'NAME'], [['42', 'node']])).toContain('PID  NAME'));
  it('show 输出 JSON', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const adapter: PortPlatformAdapter = { findListeners: vi.fn().mockResolvedValue([item]), terminateProcess: vi.fn() };
    await program(adapter).parseAsync(['node', 'cli', 'port', 'show', '8080', '--json']);
    expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual({ port: 8080, protocol: 'all', listeners: [item] });
  });
  it('kill 部分失败设置退出码并保留快照', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const adapter: PortPlatformAdapter = { findListeners: vi.fn().mockResolvedValue([item]), terminateProcess: vi.fn().mockRejectedValue(new Error('denied')) };
    await program(adapter).parseAsync(['node', 'cli', 'port', 'kill', '8080', '--json']);
    const data = JSON.parse(String(log.mock.calls[0][0]));
    expect(data.listeners).toEqual([item]);
    expect(data.remainingListeners).toEqual([item]);
    expect(process.exitCode).toBe(1);
  });
  it('非法端口以 JSON 输出错误', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const adapter: PortPlatformAdapter = { findListeners: vi.fn(), terminateProcess: vi.fn() };
    await program(adapter).parseAsync(['node', 'cli', 'port', 'show', '0', '--json']);
    expect(JSON.parse(String(error.mock.calls[0][0]))).toHaveProperty('error');
    expect(process.exitCode).toBe(1);
  });
});
