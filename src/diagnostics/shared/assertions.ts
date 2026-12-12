import { invalid } from './errors';
export interface Assertion {
  path: string;
  op: 'eq' | 'ne' | 'exists' | 'gt' | 'gte' | 'lt' | 'lte';
  value: unknown;
}
export interface AssertionResult {
  path: string;
  op: string;
  passed: boolean;
}
function equalJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b))
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((v, i) => equalJson(v, b[i]))
    );
  if (!object(a) || !object(b)) return false;
  const names = Object.keys(a);
  return (
    names.length === Object.keys(b).length &&
    names.every((k) => Object.hasOwn(b, k) && equalJson(a[k], b[k]))
  );
}
export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export function fields(
  value: unknown,
  allowed: string[],
): asserts value is Record<string, unknown> {
  if (!object(value) || Object.keys(value).some((k) => !allowed.includes(k)))
    invalid();
}
export function parseAssertions(value: unknown): Assertion[] {
  fields(value, ['assertions']);
  if (
    !Array.isArray(value.assertions) ||
    !value.assertions.length ||
    value.assertions.length > 100
  )
    invalid('断言数量无效');
  return value.assertions.map((a) => {
    fields(a, ['path', 'op', 'value']);
    if (
      typeof a.path !== 'string' ||
      (a.path !== '' && !a.path.startsWith('/')) ||
      /~(?![01])/.test(a.path)
    )
      invalid('断言路径无效');
    if (
      !['eq', 'ne', 'exists', 'gt', 'gte', 'lt', 'lte'].includes(
        String(a.op),
      ) ||
      !Object.hasOwn(a, 'value')
    )
      invalid('断言定义无效');
    if (a.op === 'exists' && typeof a.value !== 'boolean') invalid();
    if (
      ['gt', 'gte', 'lt', 'lte'].includes(String(a.op)) &&
      (typeof a.value !== 'number' || !Number.isFinite(a.value))
    )
      invalid();
    return a as unknown as Assertion;
  });
}
export function evaluateAssertions(
  root: unknown,
  assertions: Assertion[],
): AssertionResult[] {
  return assertions.map(({ path, op, value }) => {
    let actual = root,
      exists = true;
    for (const part of path === ''
      ? []
      : path
          .slice(1)
          .split('/')
          .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'))) {
      if (
        actual === null ||
        typeof actual !== 'object' ||
        !Object.hasOwn(actual, part)
      ) {
        exists = false;
        break;
      }
      actual = (actual as Record<string, unknown>)[part];
    }
    let passed = false;
    if (op === 'exists') passed = exists === value;
    else if (exists && op === 'eq') passed = equalJson(actual, value);
    else if (exists && op === 'ne') passed = !equalJson(actual, value);
    else if (
      exists &&
      typeof actual === 'number' &&
      typeof value === 'number'
    ) {
      passed =
        op === 'gt'
          ? actual > value
          : op === 'gte'
            ? actual >= value
            : op === 'lt'
              ? actual < value
              : actual <= value;
    }
    return { path, op, passed };
  });
}
