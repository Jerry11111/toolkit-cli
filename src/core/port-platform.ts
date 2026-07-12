export type PortProtocol = 'tcp' | 'udp';
export type ProtocolFilter = PortProtocol | 'all';

export interface PortListener {
  protocol: PortProtocol;
  address: string;
  port: number;
  pid: number;
  processName: string;
  executable?: string;
}

export interface PortPlatformAdapter {
  findListeners(port: number, protocol: ProtocolFilter): Promise<PortListener[]>;
  terminateProcess(pid: number, force: boolean): Promise<void>;
}

export function getPortPlatformAdapter(platform: NodeJS.Platform = process.platform): PortPlatformAdapter {
  switch (platform) {
    case 'win32': return createWindowsPortAdapter();
    case 'linux': return createLinuxPortAdapter();
    case 'darwin': return createDarwinPortAdapter();
    default: throw new Error(`不支持的平台：${platform}`);
  }
}

import { createWindowsPortAdapter } from './port-windows';
import { createLinuxPortAdapter } from './port-linux';
import { createDarwinPortAdapter } from './port-darwin';
