import { readFile, readlink } from 'node:fs/promises';
import type { PortListener, PortPlatformAdapter, PortProtocol, ProtocolFilter } from './port-platform';
import { runCommand, type CommandRunner } from '../utils/process';

type ProcInfo = { processName: string; executable?: string };
type ProcReader = (pid: number) => Promise<ProcInfo>;
type Kill = (pid: number, signal: NodeJS.Signals) => void;

const readProc: ProcReader = async (pid) => {
  const processName = (await readFile(`/proc/${pid}/comm`, 'utf8')).trim();
  try { return { processName, executable: await readlink(`/proc/${pid}/exe`) }; }
  catch { return { processName }; }
};

function endpoint(value: string): { address: string; port: number } | undefined {
  const match = value.match(/^\[?(.*?)\]?:(\d+)$/);
  return match ? { address: match[1], port: Number(match[2]) } : undefined;
}

async function parse(stdout: string, protocol: PortProtocol, port: number, procReader: ProcReader): Promise<PortListener[]> {
  const results: PortListener[] = [];
  for (const line of stdout.split(/\r?\n/).filter(Boolean)) {
    const parts = line.trim().split(/\s+/);
    const local = endpoint(parts[3]);
    const processMatch = line.match(/\("([^"]+)",pid=(\d+)/);
    if (!local || local.port !== port || !processMatch) continue;
    const pid = Number(processMatch[2]);
    let info: ProcInfo = { processName: processMatch[1] };
    try { info = await procReader(pid); } catch { /* 权限不足时保留 ss 名称 */ }
    results.push({ protocol, ...local, pid, ...info });
  }
  return results;
}

export function createLinuxPortAdapter(runner: CommandRunner = runCommand, procReader: ProcReader = readProc, kill: Kill = process.kill): PortPlatformAdapter {
  return {
    async findListeners(port: number, protocol: ProtocolFilter) {
      const protocols: PortProtocol[] = protocol === 'all' ? ['tcp', 'udp'] : [protocol];
      const groups = await Promise.all(protocols.map(async (p) => {
        try { return await parse((await runner('ss', ['-H', p === 'tcp' ? '-ltnp' : '-lunp'])).stdout, p, port, procReader); }
        catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('找不到 ss，请安装 iproute2'); throw error; }
      }));
      return groups.flat();
    },
    async terminateProcess(pid, force) { kill(pid, force ? 'SIGKILL' : 'SIGTERM'); },
  };
}
