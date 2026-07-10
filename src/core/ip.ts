import { isIP } from 'node:net';

export interface PublicIpResult {
  ip: string;
  version: 4 | 6;
  source: string;
}

interface IpService {
  name: string;
  v4: string;
  v6: string;
}

const SERVICES: IpService[] = [
  { name: 'ipify', v4: 'https://api.ipify.org', v6: 'https://api6.ipify.org' },
  { name: 'ip.sb', v4: 'https://api-ipv4.ip.sb/ip', v6: 'https://api-ipv6.ip.sb/ip' },
  { name: 'icanhazip', v4: 'https://ipv4.icanhazip.com', v6: 'https://ipv6.icanhazip.com' },
];

const TIMEOUT_MS = 5000;

export async function getPublicIp(
  options: { ipv6?: boolean } = {},
): Promise<PublicIpResult> {
  const version = options.ipv6 ? 6 : 4;
  const errors: string[] = [];

  for (const service of SERVICES) {
    const url = version === 6 ? service.v6 : service.v4;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) {
        errors.push(`${service.name}: HTTP ${res.status}`);
        continue;
      }
      const ip = (await res.text()).trim();
      if (isIP(ip) !== version) {
        errors.push(`${service.name}: 返回内容不是合法的 IPv${version} 地址`);
        continue;
      }
      return { ip, version, source: service.name };
    } catch (err) {
      errors.push(`${service.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new Error(`所有 IP 查询服务均失败：${errors.join('; ')}`);
}
