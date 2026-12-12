import { afterEach, expect, it, vi } from 'vitest';
import { writeResult, writeError } from '../../src/diagnostics/shared/output';
afterEach(() => vi.restoreAllMocks());
it('断言失败仍有完整结果和独立错误，退出 3', () => {
  const out = vi.spyOn(console, 'log').mockImplementation(() => {});
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(
    writeResult(
      'http',
      { status: 200 },
      [{ path: '/status', op: 'eq', passed: false }],
      true,
    ),
  ).toBe(3);
  expect(JSON.parse(out.mock.calls[0][0])).toEqual({
    schemaVersion: 1,
    command: 'http',
    ok: false,
    data: { status: 200 },
    assertions: [{ path: '/status', op: 'eq', passed: false }],
  });
  expect(JSON.parse(err.mock.calls[0][0]).code).toBe('ASSERTION_FAILED');
});
it('未知底层异常不回显秘密', () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(writeError(new Error('password=SECRET'), true)).toBe(1);
  expect(err.mock.calls[0][0]).not.toContain('SECRET');
});
