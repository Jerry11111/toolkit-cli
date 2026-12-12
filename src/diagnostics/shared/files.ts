import { open, lstat, realpath, type FileHandle } from 'node:fs/promises';
import { resolve, normalize } from 'node:path';
import { CliError, checkAbort, invalid } from './errors';
import { CONFIG_BYTES } from './limits';

function samePath(a: string, b: string) {
  return process.platform === 'win32'
    ? normalize(a).toLowerCase() === normalize(b).toLowerCase()
    : a === b;
}
export async function openRegularFile(
  path: string,
): Promise<{ handle: FileHandle; size: number; verify: () => Promise<void> }> {
  let handle: FileHandle | undefined;
  try {
    const absolute = resolve(path);
    const before = await lstat(absolute);
    if (
      !before.isFile() ||
      before.isSymbolicLink() ||
      !samePath(absolute, await realpath(absolute))
    )
      throw new Error();
    handle = await open(absolute, 'r');
    const stat = await handle.stat();
    if (stat.dev !== before.dev || stat.ino !== before.ino || !stat.isFile())
      throw new Error();
    const verify = async () => {
      const current = await lstat(absolute),
        opened = await handle!.stat();
      if (
        current.ino !== stat.ino ||
        current.dev !== stat.dev ||
        current.isSymbolicLink() ||
        opened.size < stat.size ||
        !samePath(absolute, await realpath(absolute))
      )
        throw new CliError('IO_ERROR', '文件在读取期间发生变更');
    };
    return { handle, size: stat.size, verify };
  } catch {
    await handle?.close();
    throw new CliError('IO_ERROR', '无法读取指定普通文件');
  }
}
export async function readBoundedFile(
  path: string,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Buffer> {
  checkAbort(signal);
  const { handle, size, verify } = await openRegularFile(path);
  try {
    if (size > maxBytes)
      throw new CliError('LIMIT_EXCEEDED', '输入文件超出大小上限');
    const data = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      checkAbort(signal);
      const { bytesRead } = await handle.read(
        data,
        offset,
        Math.min(size - offset, 65536),
        offset,
      );
      if (!bytesRead) throw new CliError('IO_ERROR', '文件在读取期间被截短');
      offset += bytesRead;
    }
    await verify();
    checkAbort(signal);
    return data;
  } catch (e) {
    if (e instanceof CliError) throw e;
    throw new CliError('IO_ERROR', '文件读取失败');
  } finally {
    await handle.close();
  }
}
export function decodeUtf8(data: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    throw new CliError('INVALID_RESPONSE', '输入不是有效 UTF-8');
  }
}
export async function readJsonFile(path: string): Promise<unknown> {
  const text = decodeUtf8(await readBoundedFile(path, CONFIG_BYTES));
  try {
    return JSON.parse(text);
  } catch {
    invalid('JSON 配置无效');
  }
}
