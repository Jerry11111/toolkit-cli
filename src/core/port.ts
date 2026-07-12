import type { PortListener, PortPlatformAdapter, ProtocolFilter } from './port-platform';

export interface KillProcessResult {
  pid: number;
  processName: string;
  success: boolean;
  error?: string;
}

export interface KillPortResult {
  port: number;
  protocol: ProtocolFilter;
  force: boolean;
  listeners: PortListener[];
  processes: KillProcessResult[];
  remainingListeners: PortListener[];
  success: boolean;
}

export interface KillPortOptions {
  protocol: ProtocolFilter;
  force: boolean;
  selfPid?: number;
  maxRetries?: number;
  retryDelayMs?: number;
}

export function parsePort(value: string): number {
  if (!/^\d+$/.test(value)) throw new Error('端口必须是 1 到 65535 之间的整数');
  const port = Number(value);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error('端口必须是 1 到 65535 之间的整数');
  }
  return port;
}

export function parseProtocol(value?: string): ProtocolFilter {
  if (value === undefined) return 'all';
  if (value !== 'tcp' && value !== 'udp') throw new Error('协议必须是 tcp 或 udp');
  return value;
}

export function findPortListeners(port: number, protocol: ProtocolFilter, adapter: PortPlatformAdapter) {
  return adapter.findListeners(port, protocol);
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const isGone = (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && error.code === 'ESRCH';

export async function killPort(port: number, options: KillPortOptions, adapter: PortPlatformAdapter): Promise<KillPortResult> {
  const listeners = await adapter.findListeners(port, options.protocol);
  if (listeners.length === 0) return { port, protocol: options.protocol, force: options.force, listeners, processes: [], remainingListeners: [], success: true };

  const unique = new Map(listeners.map((item) => [item.pid, item]));
  const processes: KillProcessResult[] = [];
  for (const item of unique.values()) {
    if (item.pid === (options.selfPid ?? process.pid)) {
      processes.push({ pid: item.pid, processName: item.processName, success: false, error: '拒绝终止当前 CLI 进程' });
      continue;
    }
    try {
      await adapter.terminateProcess(item.pid, options.force);
      processes.push({ pid: item.pid, processName: item.processName, success: true });
    } catch (error) {
      processes.push({ pid: item.pid, processName: item.processName, success: isGone(error), ...(!isGone(error) && { error: error instanceof Error ? error.message : String(error) }) });
    }
  }

  const maxRetries = options.maxRetries ?? 10;
  const retryDelayMs = options.retryDelayMs ?? 100;
  let remainingListeners = await adapter.findListeners(port, options.protocol);
  for (let attempt = 0; remainingListeners.length > 0 && attempt < maxRetries; attempt += 1) {
    if (retryDelayMs > 0) await delay(retryDelayMs);
    remainingListeners = await adapter.findListeners(port, options.protocol);
  }
  const success = processes.every((item) => item.success) && remainingListeners.length === 0;
  return { port, protocol: options.protocol, force: options.force, listeners, processes, remainingListeners, success };
}
