import { describe, expect, it, vi } from 'vitest';
import { createWindowsPortAdapter } from '../src/core/port-windows';

describe('Windows 端口适配器', () => {
  it('解析单条 TCP JSON 并规范字段', async () => {
    const runner = vi.fn().mockResolvedValue({ stdout: JSON.stringify({ Protocol: 'tcp', Address: '0.0.0.0', Port: 8080, Pid: 42, ProcessName: 'node', Executable: 'C:\\node.exe' }), stderr: '' });
    await expect(createWindowsPortAdapter(runner).findListeners(8080, 'tcp')).resolves.toEqual([{ protocol: 'tcp', address: '0.0.0.0', port: 8080, pid: 42, processName: 'node', executable: 'C:\\node.exe' }]);
  });

  it('all 查询 TCP 和 UDP 并忽略空输出', async () => {
    const runner = vi.fn().mockResolvedValueOnce({ stdout: '', stderr: '' }).mockResolvedValueOnce({ stdout: JSON.stringify([{ Protocol: 'udp', Address: '::', Port: 8080, Pid: 7, ProcessName: 'dns' }]), stderr: '' });
    const result = await createWindowsPortAdapter(runner).findListeners(8080, 'all');
    expect(result).toEqual([{ protocol: 'udp', address: '::', port: 8080, pid: 7, processName: 'dns' }]);
    expect(runner).toHaveBeenCalledTimes(2);
  });

  it('查询权限错误不得被 SilentlyContinue 吞掉', async () => {
    const runner = vi.fn().mockRejectedValue(new Error('拒绝访问'));
    await expect(createWindowsPortAdapter(runner).findListeners(8080, 'tcp')).rejects.toThrow('拒绝访问');
    const script = runner.mock.calls[0][1].at(-1) as string;
    expect(script).toContain(`Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object LocalPort -eq 8080`);
  });

  it('强制终止使用 Stop-Process -Force', async () => {
    const runner = vi.fn().mockResolvedValue({ stdout: '', stderr: '' });
    await createWindowsPortAdapter(runner).terminateProcess(42, true);
    expect(runner).toHaveBeenCalledWith('powershell.exe', expect.arrayContaining(['-NoProfile', '-NonInteractive', '-Command', 'Stop-Process -Id 42 -Force -ErrorAction Stop']));
  });
});
