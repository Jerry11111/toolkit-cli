export interface GeoResult {
  country: string;
  region: string;
  city: string;
  isp: string;
  source: string;
}

const TIMEOUT_MS = 5000;

interface GeoService {
  name: string;
  lookup(ip: string): Promise<GeoResult>;
}

async function fetchJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

const SERVICES: GeoService[] = [
  {
    name: 'ip-api',
    async lookup(ip) {
      const data = await fetchJson(
        `http://ip-api.com/json/${ip}?lang=zh-CN&fields=status,message,country,regionName,city,isp`,
      );
      if (data.status !== 'success') {
        throw new Error(String(data.message ?? 'status !== success'));
      }
      return {
        country: data.country ?? '',
        region: data.regionName ?? '',
        city: data.city ?? '',
        isp: data.isp ?? '',
        source: 'ip-api',
      };
    },
  },
  {
    name: 'ipwho.is',
    async lookup(ip) {
      const data = await fetchJson(`https://ipwho.is/${ip}`);
      if (data.success !== true) {
        throw new Error(String(data.message ?? 'success !== true'));
      }
      return {
        country: data.country ?? '',
        region: data.region ?? '',
        city: data.city ?? '',
        isp: data.connection?.isp ?? '',
        source: 'ipwho.is',
      };
    },
  },
];

export async function getIpGeo(ip: string): Promise<GeoResult> {
  const errors: string[] = [];

  for (const service of SERVICES) {
    try {
      return await service.lookup(ip);
    } catch (err) {
      errors.push(`${service.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new Error(`所有归属地查询服务均失败：${errors.join('; ')}`);
}

export function formatGeoParts(geo: GeoResult): string[] {
  const parts = [geo.country, geo.region, geo.city, geo.isp]
    .map((p) => p.trim())
    .filter((p) => p !== '');
  return parts.filter((p, i) => i === 0 || p !== parts[i - 1]);
}
