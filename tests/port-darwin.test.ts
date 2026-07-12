import { describe, expect, it, vi } from 'vitest';
import { createDarwinPortAdapter } from '../src/core/port-darwin';

describe('macOS 端口适配器', () => {
  it('解析 lsof 字段输出', async () => {
    const runner = vi.fn().mockResolvedValue({ stdout: 'p42\ncnode\nn*:8080\n', stderr: '' });
    const result = await createDarwinPortAdapter(runner, vi.fn()).findListeners(8080, 'tcp');
    expect(result).toEqual([{ protocol: 'tcp', address: '*', port: 8080, pid: 42, processName: 'node' }]);
  });

  it('按 force 选择信号', async () => {
    const kill = vi.fn();
    const adapter = createDarwinPortAdapter(vi.fn(), kill);
    await adapter.terminateProcess(42, true);
    expect(kill).toHaveBeenCalledWith(42, 'SIGKILL');
  });
});
