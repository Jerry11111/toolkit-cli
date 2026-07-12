import type { PortListener, PortPlatformAdapter, PortProtocol, ProtocolFilter } from './port-platform';
import { runCommand, type CommandRunner } from '../utils/process';
type Kill = (pid: number, signal: NodeJS.Signals) => void;

function parse(stdout: string, protocol: PortProtocol, port: number): PortListener[] {
  const results: PortListener[] = [];
  let pid: number | undefined;
  let name = '';
  for (const field of stdout.split(/\r?\n/)) {
    if (field.startsWith('p')) { pid = Number(field.slice(1)); name = ''; }
    else if (field.startsWith('c')) name = field.slice(1);
    else if (field.startsWith('n') && pid) {
      const value = field.slice(1).replace(/\s+\(LISTEN\)$/, '');
      const match = value.match(/^\[?(.*?)\]?:(\d+)$/);
      if (match && Number(match[2]) === port) results.push({ protocol, address: match[1], port, pid, processName: name || `PID ${pid}` });
    }
  }
  return results;
}

export function createDarwinPortAdapter(runner: CommandRunner = runCommand, kill: Kill = process.kill): PortPlatformAdapter {
  return {
    async findListeners(port: number, protocol: ProtocolFilter) {
      const protocols: PortProtocol[] = protocol === 'all' ? ['tcp', 'udp'] : [protocol];
      const groups = await Promise.all(protocols.map(async (p) => {
        const args = ['-nP', '-Fpcn', `-i${p.toUpperCase()}:${port}`, ...(p === 'tcp' ? ['-sTCP:LISTEN'] : [])];
        try { return parse((await runner('lsof', args)).stdout, p, port); }
        catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === 'ENOENT') throw new Error('找不到 lsof，请先安装 lsof');
          if (String(code) === '1' && !(error as { stdout?: string }).stdout?.trim()) return [];
          throw error;
        }
      }));
      return groups.flat();
    },
    async terminateProcess(pid, force) { kill(pid, force ? 'SIGKILL' : 'SIGTERM'); },
  };
}
