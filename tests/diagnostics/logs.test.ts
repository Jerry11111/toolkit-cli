import { afterEach, expect, it } from 'vitest';
import { mkdtemp, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { queryLogs } from '../../src/diagnostics/core/logs';
let dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
  dirs = [];
});
async function fixture(data: string | Buffer) {
  const d = await mkdtemp(join(tmpdir(), 'toolkit-diagnostics-logs-'));
  dirs.push(d);
  const file = join(d, 'orders.log');
  await writeFile(file, data);
  return file;
}
it('UTF-8 BOM/CRLF 字面量查询保留行号且不匹配大小写变体', async () => {
  const file = await fixture(
    '\ufeffstart\r\nO-1001 PAID\r\no-1001\r\nO-1001 done\n',
  );
  expect(await queryLogs({ file, contains: 'O-1001' })).toMatchObject({
    matchCount: 2,
    matches: [
      { line: 2, text: 'O-1001 PAID' },
      { line: 4, text: 'O-1001 done' },
    ],
  });
});
it('无匹配结果可由命令层决定是否失败', async () => {
  const file = await fixture('nothing');
  expect((await queryLogs({ file, contains: 'O-1001' })).matchCount).toBe(0);
});
it('精确文件和匹配数边界，超限拒绝部分成功', async () => {
  const file = await fixture('a\na\n');
  expect(
    (await queryLogs({ file, contains: 'a', maxBytes: '4', maxResults: '2' }))
      .matchCount,
  ).toBe(2);
  await expect(
    queryLogs({ file, contains: 'a', maxBytes: '3' }),
  ).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' });
  await expect(
    queryLogs({ file, contains: 'a', maxResults: '1' }),
  ).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' });
});
it.each([Buffer.from([255]), Buffer.from('a\0b'), Buffer.alloc(65537, 97)])(
  '拒绝非法编码、NUL 或超长行 %#',
  async (data) => {
    const file = await fixture(data);
    await expect(queryLogs({ file, contains: 'a' })).rejects.toMatchObject({
      exitCode: 1,
    });
  },
);
it('拒绝空条件并响应中断', async () => {
  const file = await fixture('a');
  await expect(queryLogs({ file, contains: '' })).rejects.toMatchObject({
    exitCode: 2,
  });
  const controller = new AbortController();
  controller.abort('interrupt');
  await expect(
    queryLogs({ file, contains: 'a' }, controller.signal),
  ).rejects.toMatchObject({ exitCode: 130 });
});
it('拒绝经过目录 junction 的路径', async () => {
  const file = await fixture('a');
  const d = await mkdtemp(join(tmpdir(), 'toolkit-diagnostics-link-'));
  dirs.push(d);
  const link = join(d, 'link');
  await symlink(
    join(file, '..'),
    link,
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  await expect(
    queryLogs({ file: join(link, 'orders.log'), contains: 'a' }),
  ).rejects.toMatchObject({ code: 'IO_ERROR' });
});
