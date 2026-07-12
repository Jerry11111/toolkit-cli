import { describe, expect, it } from 'vitest';
import { getPortPlatformAdapter } from '../src/core/port-platform';

describe('平台选择', () => {
  it.each(['win32', 'linux', 'darwin'] as const)('支持 %s', (platform) => {
    expect(getPortPlatformAdapter(platform)).toHaveProperty('findListeners');
  });
  it('拒绝不支持的平台', () => {
    expect(() => getPortPlatformAdapter('freebsd')).toThrow('不支持的平台');
  });
});
