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
