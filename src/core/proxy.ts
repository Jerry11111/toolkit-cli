import { EnvHttpProxyAgent, ProxyAgent, setGlobalDispatcher } from 'undici';

export type ProxyMode =
  | { mode: 'explicit'; url: string }
  | { mode: 'env'; httpsProxy?: { url: string; source: string } }
  | { mode: 'direct' };

const PROXY_ENV_VARS = ['http_proxy', 'HTTP_PROXY', 'https_proxy', 'HTTPS_PROXY'];
const HTTPS_ENV_VARS = ['https_proxy', 'HTTPS_PROXY'];

export function resolveProxyMode(
  proxyOpt: string | false | undefined,
  env: NodeJS.ProcessEnv = process.env,
): ProxyMode {
  if (typeof proxyOpt === 'string') {
    let protocol: string | undefined;
    try {
      protocol = new URL(proxyOpt).protocol;
    } catch {
      // URL 不可解析，与协议不支持走同一错误出口
    }
    if (protocol !== 'http:' && protocol !== 'https:') {
      throw new Error(`无效的代理地址：${proxyOpt}（仅支持 http:// 或 https://）`);
    }
    return { mode: 'explicit', url: proxyOpt };
  }
  if (proxyOpt === false) {
    return { mode: 'direct' };
  }
  if (!PROXY_ENV_VARS.some((name) => Boolean(env[name]))) {
    return { mode: 'direct' };
  }
  for (const source of HTTPS_ENV_VARS) {
    const url = env[source];
    if (url) {
      return { mode: 'env', httpsProxy: { url, source } };
    }
  }
  return { mode: 'env' };
}

export function setupProxy(mode: ProxyMode): void {
  if (mode.mode === 'explicit') {
    setGlobalDispatcher(new ProxyAgent(mode.url));
  } else if (mode.mode === 'env') {
    setGlobalDispatcher(new EnvHttpProxyAgent());
  }
  // direct：不设置，保持 Node 默认直连行为
}

export interface ProxyJson {
  used: boolean;
  url?: string;
  source?: string;
}

export function toProxyJson(mode: ProxyMode): ProxyJson {
  if (mode.mode === 'explicit') {
    return { used: true, url: mode.url, source: '--proxy' };
  }
  if (mode.mode === 'env' && mode.httpsProxy) {
    return { used: true, url: mode.httpsProxy.url, source: mode.httpsProxy.source };
  }
  return { used: false };
}

export function formatProxyNote(mode: ProxyMode): string {
  const info = toProxyJson(mode);
  return info.used ? `(经由代理 ${info.url})` : '(直连)';
}
