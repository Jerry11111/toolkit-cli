import type { Command } from 'commander';
import { findPortListeners, killPort, parsePort, parseProtocol } from '../core/port';
import { getPortPlatformAdapter, type PortListener, type PortPlatformAdapter } from '../core/port-platform';
import { printError, printResult } from '../utils/output';

type Options = { protocol?: string; force?: boolean; json?: boolean };

export function formatTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((header, index) => Math.max(header.length, ...rows.map((row) => (row[index] ?? '').length)));
  return [headers, ...rows].map((row) => row.map((cell, index) => cell.padEnd(widths[index])).join('  ').trimEnd()).join('\n');
}

const listenerRows = (items: PortListener[]) => items.map((item) => [item.protocol, item.address, String(item.port), String(item.pid), item.processName, item.executable ?? '']);

export function registerPortCommand(program: Command, injectedAdapter?: PortPlatformAdapter): void {
  const port = program.command('port').description('查询或关闭指定端口');
  port.command('show <port>')
    .description('展示监听指定端口的应用')
    .option('--protocol <protocol>', '仅查询 tcp 或 udp')
    .option('--json', '以 JSON 格式输出')
    .action(async (value: string, opts: Options) => {
      try {
        const parsedPort = parsePort(value); const protocol = parseProtocol(opts.protocol);
        const listeners = await findPortListeners(parsedPort, protocol, injectedAdapter ?? getPortPlatformAdapter());
        const data = { port: parsedPort, protocol, listeners };
        const text = listeners.length ? formatTable(['PROTOCOL', 'ADDRESS', 'PORT', 'PID', 'PROCESS', 'EXECUTABLE'], listenerRows(listeners)) : `端口 ${parsedPort} 未被占用`;
        printResult(data, { json: opts.json, text });
      } catch (error) { printError(error instanceof Error ? error.message : String(error), { json: opts.json }); }
    });

  port.command('kill <port>')
    .description('终止监听指定端口的应用')
    .option('--protocol <protocol>', '仅处理 tcp 或 udp')
    .option('--force', '强制终止进程')
    .option('--json', '以 JSON 格式输出')
    .action(async (value: string, opts: Options) => {
      try {
        const parsedPort = parsePort(value); const protocol = parseProtocol(opts.protocol);
        const result = await killPort(parsedPort, { protocol, force: Boolean(opts.force) }, injectedAdapter ?? getPortPlatformAdapter());
        const rows = result.processes.map((item) => [String(item.pid), item.processName, item.success ? '已终止' : `失败：${item.error}`]);
        const text = result.listeners.length === 0 ? `端口 ${parsedPort} 未被占用` : formatTable(['PID', 'PROCESS', 'RESULT'], rows);
        printResult(result as unknown as Record<string, unknown>, { json: opts.json, text });
        if (!result.success) process.exitCode = 1;
      } catch (error) { printError(error instanceof Error ? error.message : String(error), { json: opts.json }); }
    });
}
