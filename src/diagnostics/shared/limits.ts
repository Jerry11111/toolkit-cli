import { invalid } from './errors';
export const CONFIG_BYTES = 65536;
export const RESULT_BYTES = 2 * 1024 * 1024;
export function positiveInteger(
  value: unknown,
  defaultValue: number,
  max: number,
  allowZero = false,
): number {
  if (value === undefined) return defaultValue;
  if (!/^[0-9]+$/.test(String(value))) invalid('整数参数无效');
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < (allowZero ? 0 : 1) || n > max)
    invalid('整数参数超出范围');
  return n;
}
