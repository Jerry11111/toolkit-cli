import { execFile, fork } from 'node:child_process';
import { access } from 'node:fs/promises';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

const exec = promisify(execFile);
let child: ReturnType<typeof fork> | undefined;
afterEach(() => { if (child && !child.killed) child.kill('SIGKILL'); child = undefined; });

async function waitForListener(port: number, pid: number, timeoutMs = 8_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const shown = await exec(process.execPath, ['dist/index.js', 'port', 'show', String(port), '--protocol', 'tcp', '--json']);
    const data = JSON.parse(shown.stdout) as { listeners: Array<{ pid: number; port: number }> };
    if (data.listeners.some((item) => item.pid === pid && item.port === port)) return data;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`等待端口 ${port} 的 PID ${pid} 出现在系统监听表超时`);
}

describe('port 命令集成', () => {
  it.runIf(process.env.RUN_PORT_INTEGRATION === '1')('查询、关闭并幂等关闭临时 TCP 服务', { timeout: 20_000 }, async ({ skip }) => {
    await access('dist/index.js');
    try {
      await exec(process.execPath, ['dist/index.js', 'port', 'show', '65535', '--protocol', 'tcp', '--json']);
    } catch (error) {
      skip(`当前环境无权读取系统端口表：${(error as Error).message}`);
    }
    child = fork('tests/fixtures/tcp-server.mjs', { silent: true });
    const port = await new Promise<number>((resolve, reject) => {
      child!.once('message', (message: unknown) => resolve((message as { port: number }).port));
      child!.once('error', reject);
    });
    const shown = await waitForListener(port, child.pid!);
    expect(shown.listeners).toEqual(expect.arrayContaining([expect.objectContaining({ pid: child.pid, port })]));
    const killed = await exec(process.execPath, ['dist/index.js', 'port', 'kill', String(port), '--protocol', 'tcp', '--json']);
    expect(JSON.parse(killed.stdout).success).toBe(true);
    const repeated = await exec(process.execPath, ['dist/index.js', 'port', 'kill', String(port), '--protocol', 'tcp', '--json']);
    expect(JSON.parse(repeated.stdout)).toMatchObject({ listeners: [], success: true });
  });
});
