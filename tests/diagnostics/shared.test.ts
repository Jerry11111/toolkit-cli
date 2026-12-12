import { describe, expect, it } from 'vitest';
import {
  evaluateAssertions,
  parseAssertions,
} from '../../src/diagnostics/shared/assertions';
import { positiveInteger } from '../../src/diagnostics/shared/limits';

describe('业务断言', () => {
  it('JSON 对象比较不受结果适配器的空原型容器影响', () => {
    const row = Object.assign(Object.create(null), { status: 'PAID' });
    expect(
      evaluateAssertions(
        { row },
        parseAssertions({
          assertions: [{ path: '/row', op: 'eq', value: { status: 'PAID' } }],
        }),
      )[0].passed,
    ).toBe(true);
  });
  it('区分缺失、null 和类型，支持 JSON Pointer 转义', () => {
    const a = parseAssertions({
      assertions: [
        { path: '/a~1b/~0', op: 'eq', value: 1 },
        { path: '/nil', op: 'exists', value: true },
        { path: '/missing', op: 'exists', value: false },
        { path: '/nil', op: 'eq', value: null },
        { path: '/a~1b/~0', op: 'eq', value: '1' },
        { path: '/toString', op: 'exists', value: false },
      ],
    });
    expect(
      evaluateAssertions({ 'a/b': { '~': 1 }, nil: null }, a).map(
        (r) => r.passed,
      ),
    ).toEqual([true, true, true, true, false, true]);
  });
  it.each([
    { assertions: [] },
    { assertions: [{ path: '/a~2', op: 'eq', value: 1 }] },
    { assertions: [{ path: '/a', op: 'eval', value: 'process.exit()' }] },
    { assertions: [{ path: '/a', op: 'gt', value: '1' }] },
    { assertions: [{ path: '/a', op: 'exists', value: 1 }] },
    { assertions: [{ path: '/a', op: 'eq' }] },
    { assertions: Array(101).fill({ path: '', op: 'eq', value: null }) },
    { assertions: [{ path: '', op: 'eq', value: null, extra: true }] },
  ])('拒绝无效定义 %#', (value) =>
    expect(() => parseAssertions(value)).toThrow(),
  );
  it('严格比较对象，数值关系不做字符串转换', () => {
    const a = parseAssertions({
      assertions: [
        { path: '/obj', op: 'eq', value: { b: 2, a: 1 } },
        { path: '/n', op: 'gte', value: 2 },
        { path: '/missing', op: 'ne', value: null },
      ],
    });
    expect(
      evaluateAssertions({ obj: { a: 1, b: 2 }, n: '3' }, a).map(
        (r) => r.passed,
      ),
    ).toEqual([true, false, false]);
  });
});
it('限制参数范围，拒绝零、小数和非数字', () => {
  expect(positiveInteger(undefined, 100, 1000)).toBe(100);
  expect(positiveInteger('0', 1, 1000, true)).toBe(0);
  for (const n of ['1.5', '-1', 'NaN', '1001', '0'])
    expect(() => positiveInteger(n, 100, 1000)).toThrow();
});
