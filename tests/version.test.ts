import { describe, expect, it } from 'vitest';
import packageJson from '../package.json';
import { CLI_VERSION } from '../src/version';

describe('CLI 版本', () => {
  it('始终取自 package.json', () => {
    expect(CLI_VERSION).toBe(packageJson.version);
  });
});
