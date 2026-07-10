import type { Command } from 'commander';
import { getPublicIp } from '../core/ip';
import { printError, printResult } from '../utils/output';

export function registerIpCommand(program: Command): void {
  program
    .command('ip')
    .description('查询本机外网 IP 地址')
    .option('--ipv6', '查询 IPv6 地址（默认查询 IPv4）')
    .option('--json', '以 JSON 格式输出')
    .action(async (opts: { ipv6?: boolean; json?: boolean }) => {
      try {
        const result = await getPublicIp({ ipv6: opts.ipv6 });
        printResult({ ...result }, { json: opts.json, text: result.ip });
      } catch (err) {
        printError(err instanceof Error ? err.message : String(err), {
          json: opts.json,
        });
      }
    });
}
