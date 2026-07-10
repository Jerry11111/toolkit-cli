import type { Command } from 'commander';
import { formatGeoParts, getIpGeo, type GeoResult } from '../core/geo';
import { getPublicIp } from '../core/ip';
import { formatProxyNote, resolveProxyMode, toProxyJson } from '../core/proxy';
import { printError, printResult } from '../utils/output';

interface IpOptions {
  ipv6?: boolean;
  geo: boolean;
  checkProxy?: boolean;
  json?: boolean;
}

export function registerIpCommand(program: Command): void {
  program
    .command('ip')
    .description('查询本机外网 IP 地址及归属地')
    .option('--ipv6', '查询 IPv6 地址（默认查询 IPv4）')
    .option('--no-geo', '不查询归属地，只输出 IP')
    .option('--check-proxy', '标注本次查询是否经由代理')
    .option('--json', '以 JSON 格式输出')
    .action(async (opts: IpOptions, cmd: Command) => {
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
        const parts = [result.ip, ...(geo ? formatGeoParts(geo) : [])];
        const data: Record<string, unknown> = { ...result };
        if (geo) {
          data.geo = geo;
        }
        if (opts.checkProxy) {
          // 与 preAction 钩子同一决策函数、同一输入，结果必然一致
          const mode = resolveProxyMode(
            cmd.optsWithGlobals().proxy as string | false | undefined,
          );
          parts.push(formatProxyNote(mode));
          data.proxy = toProxyJson(mode);
        }
        printResult(data, { json: opts.json, text: parts.join(' ') });
      } catch (err) {
        printError(err instanceof Error ? err.message : String(err), {
          json: opts.json,
        });
      }
    });
}
