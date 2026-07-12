import type { PortListener, PortPlatformAdapter, PortProtocol, ProtocolFilter } from './port-platform';
import { runCommand, type CommandRunner } from '../utils/process';

type Raw = { Protocol: PortProtocol; Address: string; Port: number; Pid: number; ProcessName?: string; Executable?: string };
const baseArgs = ['-NoProfile', '-NonInteractive', '-Command'];

function queryScript(port: number, protocol: PortProtocol): string {
  const source = protocol === 'tcp'
    ? `Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object LocalPort -eq ${port}`
    : `Get-NetUDPEndpoint -ErrorAction Stop | Where-Object LocalPort -eq ${port}`;
  return `$items=@(${source}); @($items | ForEach-Object { $p=Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; [pscustomobject]@{Protocol='${protocol}';Address=$_.LocalAddress;Port=$_.LocalPort;Pid=$_.OwningProcess;ProcessName=$p.ProcessName;Executable=$p.Path} }) | ConvertTo-Json -Compress`;
}

function parse(stdout: string): PortListener[] {
  if (!stdout.trim()) return [];
  const value = JSON.parse(stdout) as Raw | Raw[];
  return (Array.isArray(value) ? value : [value]).map((item) => ({
    protocol: item.Protocol, address: item.Address, port: Number(item.Port), pid: Number(item.Pid),
    processName: item.ProcessName || `PID ${item.Pid}`, ...(item.Executable ? { executable: item.Executable } : {}),
  }));
}

export function createWindowsPortAdapter(runner: CommandRunner = runCommand): PortPlatformAdapter {
  return {
    async findListeners(port: number, protocol: ProtocolFilter) {
      const protocols: PortProtocol[] = protocol === 'all' ? ['tcp', 'udp'] : [protocol];
      const groups = await Promise.all(protocols.map(async (p) => parse((await runner('powershell.exe', [...baseArgs, queryScript(port, p)])).stdout)));
      return groups.flat();
    },
    async terminateProcess(pid: number, force: boolean) {
      const command = `Stop-Process -Id ${pid}${force ? ' -Force' : ''} -ErrorAction Stop`;
      await runner('powershell.exe', [...baseArgs, command]);
    },
  };
}
