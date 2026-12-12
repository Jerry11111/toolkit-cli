import { openRegularFile } from '../shared/files';
import { CliError, checkAbort, deadline, invalid } from '../shared/errors';
import { positiveInteger } from '../shared/limits';
export interface LogsOptions {
  file: string;
  contains: string;
  maxResults?: unknown;
  maxBytes?: unknown;
  minMatches?: unknown;
  timeoutMs?: unknown;
}
export async function queryLogs(options: LogsOptions, signal?: AbortSignal) {
  if (
    typeof options.contains !== 'string' ||
    !options.contains.length ||
    /[\r\n\0]/.test(options.contains)
  )
    invalid('日志条件必须是非空单行字面量');
  const maxResults = positiveInteger(options.maxResults, 100, 1000);
  const maxBytes = positiveInteger(options.maxBytes, 10485760, 104857600);
  positiveInteger(options.minMatches, 1, 1000, true);
  const timer = deadline(
    positiveInteger(options.timeoutMs, 10000, 60000),
    signal,
  );
  const matches: { line: number; text: string }[] = [];
  let handle: Awaited<ReturnType<typeof openRegularFile>> | undefined;
  try {
    checkAbort(timer.signal);
    handle = await openRegularFile(options.file);
    if (handle.size > maxBytes)
      throw new CliError('LIMIT_EXCEEDED', '日志文件超出扫描大小上限');
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let pending = '',
      line = 0,
      offset = 0;
    const accept = (text: string) => {
      line++;
      if (text.endsWith('\r')) text = text.slice(0, -1);
      if (Buffer.byteLength(text) > 65536)
        throw new CliError('LIMIT_EXCEEDED', '日志单行超出上限');
      if (text.includes(options.contains)) {
        matches.push({ line, text });
        if (matches.length > maxResults)
          throw new CliError('LIMIT_EXCEEDED', '日志匹配数超出上限');
      }
    };
    while (offset < handle.size) {
      checkAbort(timer.signal);
      const buffer = Buffer.alloc(Math.min(16384, handle.size - offset));
      const { bytesRead } = await handle.handle.read(
        buffer,
        0,
        buffer.length,
        offset,
      );
      if (!bytesRead) throw new CliError('IO_ERROR', '日志读取期间被截短');
      offset += bytesRead;
      const decoded = decoder.decode(buffer.subarray(0, bytesRead), {
        stream: true,
      });
      if (decoded.includes('\0'))
        throw new CliError('INVALID_RESPONSE', '日志含 NUL 字符');
      pending += decoded;
      let end: number;
      while ((end = pending.indexOf('\n')) !== -1) {
        accept(pending.slice(0, end));
        pending = pending.slice(end + 1);
      }
      if (Buffer.byteLength(pending) > 65537)
        throw new CliError('LIMIT_EXCEEDED', '日志单行超出上限');
    }
    pending += decoder.decode();
    if (pending.length) accept(pending);
    await handle.verify();
    checkAbort(timer.signal);
    return { matches, matchCount: matches.length, scannedBytes: offset };
  } catch (e) {
    checkAbort(timer.signal);
    if (e instanceof CliError) throw e;
    throw new CliError('INVALID_RESPONSE', '日志读取或 UTF-8 解码失败');
  } finally {
    timer.close();
    await handle?.handle.close();
  }
}
