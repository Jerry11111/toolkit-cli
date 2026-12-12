export class CliError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly exitCode: 1 | 2 | 3 | 130 = 1,
  ) {
    super(message);
  }
}
export function invalid(message = '参数或配置无效'): never {
  throw new CliError('INVALID_ARGUMENT', message, 2);
}
export function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted)
    throw new CliError(
      signal.reason === 'interrupt' ? 'INTERRUPTED' : 'TIMEOUT',
      signal.reason === 'interrupt' ? '操作已中断' : '操作超时',
      signal.reason === 'interrupt' ? 130 : 1,
    );
}
export function deadline(ms: number, parent?: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort(parent?.reason);
  parent?.addEventListener('abort', abort, { once: true });
  if (parent?.aborted) abort();
  const timer = setTimeout(() => controller.abort('timeout'), ms);
  return {
    signal: controller.signal,
    close() {
      clearTimeout(timer);
      parent?.removeEventListener('abort', abort);
    },
  };
}
