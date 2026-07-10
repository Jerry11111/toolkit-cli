import type { Command } from 'commander';
import { formatGeoParts, getIpGeo, type GeoResult } from '../core/geo';
import { getPublicIp } from '../core/ip';
import { printError, printResult } from '../utils/output';

export function registerIpCommand(program: Command): void {
  program
    .command('ip')
    .description('查询本机外网 IP 地址及归属地')
    .option('--ipv6', '查询 IPv6 地址（默认查询 IPv4）')
    .option('--no-geo', '不查询归属地，只输出 IP')
    .option('--json', '以 JSON 格式输出')
    .action(async (opts: { ipv6?: boolean; geo: boolean; json?: boolean }) => {
      try {
        const result = await getPublicIp({ ipv6: opts.ipv6 });
        let geo: GeoResult | undefined;
        if (opts.geo) {
          try {
            geo = await getIpGeo(result.ip);
          } catch {
            // 归属地是附加信息，查询失败时静默降级为只输出 IP
          }
        }
        const text = geo ? [result.ip, ...formatGeoParts(geo)].join(' ') : result.ip;
        const data: Record<string, unknown> = { ...result };
        if (geo) {
          data.geo = geo;
        }
        printResult(data, { json: opts.json, text });
      } catch (err) {
        printError(err instanceof Error ? err.message : String(err), {
          json: opts.json,
        });
      }
    });
}
