import { describe, expect, it, vi } from 'vitest';
import { createLinuxPortAdapter } from '../src/core/port-linux';

describe('Linux 端口适配器', () => {
  it('解析 ss TCP 与 UDP 输出', async () => {
    const runner = vi.fn()
      .mockResolvedValueOnce({ stdout: 'LISTEN 0 511 0.0.0.0:8080 0.0.0.0:* users:(("node",pid=42,fd=20))\n', stderr: '' })
      .mockResolvedValueOnce({ stdout: 'UNCONN 0 0 [::]:8080 [::]:* users:(("dns",pid=7,fd=3))\n', stderr: '' });
    const procReader = vi.fn().mockImplementation(async (pid: number) => ({ processName: `p${pid}`, executable: `/proc/${pid}/exe` }));
    await expect(createLinuxPortAdapter(runner, procReader).findListeners(8080, 'all')).resolves.toEqual([
      { protocol: 'tcp', address: '0.0.0.0', port: 8080, pid: 42, processName: 'p42', executable: '/proc/42/exe' },
      { protocol: 'udp', address: '::', port: 8080, pid: 7, processName: 'p7', executable: '/proc/7/exe' },
    ]);
  });

  it('按 force 选择信号', async () => {
    const kill = vi.fn();
    const adapter = createLinuxPortAdapter(vi.fn(), vi.fn(), kill);
    await adapter.terminateProcess(42, false);
    await adapter.terminateProcess(7, true);
    expect(kill).toHaveBeenNthCalledWith(1, 42, 'SIGTERM');
    expect(kill).toHaveBeenNthCalledWith(2, 7, 'SIGKILL');
  });
});
