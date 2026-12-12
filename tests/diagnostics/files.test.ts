import { afterEach, expect, it } from 'vitest';
import {
  mkdtemp,
  writeFile,
  rm,
  mkdir,
  truncate,
  rename,
  appendFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  readBoundedFile,
  readJsonFile,
  openRegularFile,
} from '../../src/diagnostics/shared/files';
const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});
it('在大小边界内读取，拒绝超限及目录', async () => {
  const d = await mkdtemp(join(tmpdir(), 'toolkit-diagnostics-'));
  dirs.push(d);
  const f = join(d, 'input');
  await writeFile(f, Buffer.alloc(65536, 97));
  expect((await readBoundedFile(f, 65536)).length).toBe(65536);
  await writeFile(f, Buffer.alloc(65537));
  await expect(readBoundedFile(f, 65536)).rejects.toMatchObject({
    code: 'LIMIT_EXCEEDED',
  });
  await mkdir(join(d, 'dir'));
  await expect(readBoundedFile(join(d, 'dir'), 65536)).rejects.toMatchObject({
    code: 'IO_ERROR',
  });
});
it('畸形 JSON 是配置错误且不回显内容', async () => {
  const d = await mkdtemp(join(tmpdir(), 'toolkit-diagnostics-'));
  dirs.push(d);
  const f = join(d, 'secret.json');
  await writeFile(f, '{"password":"SECRET"');
  await expect(readJsonFile(f)).rejects.toMatchObject({
    code: 'INVALID_ARGUMENT',
    exitCode: 2,
  });
});
it('固定句柄检测截短和路径替换，允许后续追加但不改变起始大小', async () => {
  const d = await mkdtemp(join(tmpdir(), 'toolkit-diagnostics-change-'));
  dirs.push(d);
  const file = join(d, 'orders.log');
  await writeFile(file, 'abc');
  let opened = await openRegularFile(file);
  try {
    await appendFile(file, 'more');
    expect(opened.size).toBe(3);
    await expect(opened.verify()).resolves.toBeUndefined();
    await truncate(file, 1);
    await expect(opened.verify()).rejects.toMatchObject({ code: 'IO_ERROR' });
  } finally {
    await opened.handle.close();
  }
  await writeFile(file, 'abc');
  opened = await openRegularFile(file);
  try {
    await rename(file, join(d, 'old'));
    await writeFile(file, 'new');
    await expect(opened.verify()).rejects.toMatchObject({ code: 'IO_ERROR' });
  } finally {
    await opened.handle.close();
  }
});
