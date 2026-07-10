import { afterEach, describe, expect, it, vi } from 'vitest';
import { printError, printResult } from '../src/utils/output';

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

describe('printResult', () => {
  it('文本模式输出 text 字段到 stdout', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    printResult({ ip: '1.2.3.4' }, { text: '1.2.3.4' });
    expect(log).toHaveBeenCalledWith('1.2.3.4');
  });

  it('JSON 模式输出可解析的 JSON 到 stdout', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    printResult({ ip: '1.2.3.4', version: 4 }, { json: true, text: '1.2.3.4' });
    expect(JSON.parse(log.mock.calls[0][0])).toEqual({ ip: '1.2.3.4', version: 4 });
  });
});

describe('printError', () => {
  it('文本模式输出错误到 stderr 并设置退出码 1', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    printError('查询失败');
    expect(error).toHaveBeenCalledWith('错误：查询失败');
    expect(process.exitCode).toBe(1);
  });

  it('JSON 模式输出 {"error": ...} 到 stderr 并设置退出码 1', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    printError('查询失败', { json: true });
    expect(JSON.parse(error.mock.calls[0][0])).toEqual({ error: '查询失败' });
    expect(process.exitCode).toBe(1);
  });
});
