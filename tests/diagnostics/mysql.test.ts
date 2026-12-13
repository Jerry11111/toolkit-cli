import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const state = vi.hoisted(() => ({
  options: undefined as any,
  calls: [] as string[],
  values: [] as unknown[],
  rows: [['O-1001', 'PAID']] as unknown[][],
  fields: ['order_no', 'status'],
  destroyed: false,
}));
vi.mock('mysql2', () => ({
  default: {
    createConnection(options: unknown) {
      state.options = options;
      return {
        on() {
          return this;
        },
        promise: () => ({
          query: async (sql: string) => {
            state.calls.push(sql);
          },
          end: async () => {
            state.calls.push('end');
          },
        }),
        execute(sql: string, values: unknown[]) {
          state.calls.push(sql);
          state.values = values;
          return {
            stream() {
              const stream = new Readable({ objectMode: true, read() {} });
              queueMicrotask(() => {
                stream.emit(
                  'fields',
                  state.fields.map((name) => ({ name })),
                );
                for (const row of state.rows) stream.push(row);
                stream.push(null);
              });
              return stream;
            },
          };
        },
        destroy() {
          state.destroyed = true;
        },
      };
    },
  },
}));
import { queryMysql } from '../../src/diagnostics/core/mysql';
let dirs: string[] = [];
beforeEach(() => {
  state.options = undefined;
  state.calls = [];
  state.values = [];
  state.rows = [['O-1001', 'PAID']];
  state.fields = ['order_no', 'status'];
  state.destroyed = false;
  vi.stubEnv('TOOLKIT_MYSQL_TEST_PASSWORD', 'SECRET');
});
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});
async function fixture(
  config: unknown = {
    host: '127.0.0.1',
    database: 'orders_test',
    user: 'orders_ro',
    passwordEnv: 'TOOLKIT_MYSQL_TEST_PASSWORD',
    tls: false,
  },
  sql = 'SELECT order_no,status FROM orders WHERE order_no=?',
  params: unknown = ["x' OR 1=1 --"],
) {
  const d = await mkdtemp(join(tmpdir(), 'toolkit-diagnostics-db-'));
  dirs.push(d);
  await Promise.all([
    writeFile(join(d, 'config.json'), JSON.stringify(config)),
    writeFile(join(d, 'order.sql'), sql),
    writeFile(join(d, 'params.json'), JSON.stringify(params)),
  ]);
  return {
    config: join(d, 'config.json'),
    sqlFile: join(d, 'order.sql'),
    paramsFile: join(d, 'params.json'),
  };
}
it('执行只读事务、参数绑定并最终 rollback 和关闭', async () => {
  const result = await queryMysql({
    host: '127.0.0.1',
    port: '3307',
    database: 'orders_test',
    user: 'orders_ro',
    passwordEnv: 'TOOLKIT_MYSQL_TEST_PASSWORD',
    sql: 'SELECT order_no,status FROM orders WHERE order_no=?',
    params: JSON.stringify(["x' OR 1=1 --"]),
  });
  expect(result).toEqual({
    columns: ['order_no', 'status'],
    rows: [{ order_no: 'O-1001', status: 'PAID' }],
    rowCount: 1,
  });
  expect(state.calls[0]).toBe('START TRANSACTION READ ONLY');
  expect(state.calls.at(-2)).toBe('ROLLBACK');
  expect(state.calls.at(-1)).toBe('end');
  expect(state.values).toEqual(["x' OR 1=1 --"]);
  expect(state.options).toMatchObject({
    host: '127.0.0.1',
    port: 3307,
    database: 'orders_test',
    user: 'orders_ro',
    password: 'SECRET',
    ssl: { rejectUnauthorized: true },
    multipleStatements: false,
    rowsAsArray: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    dateStrings: true,
    decimalNumbers: false,
    flags: ['-LOCAL_FILES'],
  });
});
it.each([
  {
    host: 'example.com',
    database: 't',
    user: 'r',
    passwordEnv: 'TOOLKIT_MYSQL_TEST_PASSWORD',
    tls: false,
  },
  { host: '127.0.0.1', database: 't', user: 'r', password: 'SECRET' },
  {
    host: '127.0.0.1',
    database: 't',
    user: 'r',
    passwordEnv: 'MISSING_TEST_ENV',
  },
])('配置无效时不建立连接 %#', async (config) => {
  await expect(queryMysql(await fixture(config))).rejects.toMatchObject({
    exitCode: 2,
  });
  expect(state.options).toBeUndefined();
});
it('写语句和占位错误在建连前被拒绝', async () => {
  await expect(
    queryMysql(await fixture(undefined, 'DELETE FROM orders', [])),
  ).rejects.toMatchObject({ exitCode: 2 });
  expect(state.options).toBeUndefined();
});
it('TLS 默认验证证书', async () => {
  await queryMysql(
    await fixture({
      host: 'db.example.test',
      database: 't',
      user: 'r',
      passwordEnv: 'TOOLKIT_MYSQL_TEST_PASSWORD',
    }),
  );
  expect(state.options.ssl).toEqual({ rejectUnauthorized: true });
});
it('大整数/小数/日期字符串和 NULL 保持，拒绝重复列/二进制', async () => {
  const opts = await fixture();
  state.fields = ['big', 'decimal', 'date', 'nil'];
  state.rows = [['9007199254740993', '1.20', '2026-12-12', null]];
  expect((await queryMysql(opts)).rows[0]).toEqual({
    big: '9007199254740993',
    decimal: '1.20',
    date: '2026-12-12',
    nil: null,
  });
  state.fields = ['x', 'x'];
  state.rows = [[1, 2]];
  await expect(queryMysql(opts)).rejects.toMatchObject({
    code: 'INVALID_RESPONSE',
  });
  state.fields = ['x'];
  state.rows = [[Buffer.from('binary')]];
  await expect(queryMysql(opts)).rejects.toMatchObject({
    code: 'INVALID_RESPONSE',
  });
});
it('行或字节超限销毁连接，不返回截断成功', async () => {
  const opts = await fixture();
  state.rows = [
    ['a', 'x'],
    ['b', 'x'],
  ];
  await expect(queryMysql({ ...opts, maxRows: '1' })).rejects.toMatchObject({
    code: 'LIMIT_EXCEEDED',
  });
  expect(state.destroyed).toBe(true);
  state.rows = [['x'.repeat(2097153), 'x']];
  await expect(queryMysql(opts)).rejects.toMatchObject({
    code: 'LIMIT_EXCEEDED',
  });
});
it('预先中断时无连接', async () => {
  const opts = await fixture();
  const c = new AbortController();
  c.abort('interrupt');
  await expect(queryMysql(opts, c.signal)).rejects.toMatchObject({
    exitCode: 130,
  });
  expect(state.options).toBeUndefined();
});
it('结果大小包含列名和完整 data 对象开销', async () => {
  const opts = await fixture();
  state.fields = ['x'.repeat(256)];
  state.rows = [['x'.repeat(2097152 - 280)]];
  await expect(queryMysql(opts)).rejects.toMatchObject({
    code: 'LIMIT_EXCEEDED',
  });
});
