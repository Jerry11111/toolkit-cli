import { expect, it } from 'vitest';
import { resolve } from 'node:path';
import { queryMysql } from '../../../src/diagnostics/core/mysql';
import {
  evaluateAssertions,
  parseAssertions,
} from '../../../src/diagnostics/shared/assertions';
import { readJsonFile } from '../../../src/diagnostics/shared/files';
const config = process.env.TOOLKIT_TEST_MYSQL_CONFIG;
if (process.env.TOOLKIT_REQUIRE_MYSQL_TESTS === '1' && !config)
  throw new Error('必须提供独立 MySQL 测试配置 TOOLKIT_TEST_MYSQL_CONFIG');
it.skipIf(!config)('真实隔离 MySQL 订单参数查询及断言', async () => {
  const data = await queryMysql({
    config: config!,
    sqlFile: resolve('docs/examples/diagnostics/order.sql'),
    paramsFile: resolve('docs/examples/diagnostics/order-params.json'),
  });
  const assertions = parseAssertions(
    await readJsonFile(resolve('docs/examples/diagnostics/mysql-order.json')),
  );
  expect(evaluateAssertions(data, assertions).every((a) => a.passed)).toBe(
    true,
  );
});
it.skipIf(!config)('真实 MySQL 排序/偏移/聚合和行数哨兵', async () => {
  const dir = resolve('docs/examples/diagnostics');
  const ordered = await queryMysql({
    config: config!,
    sqlFile: resolve(dir, 'order-sort.sql'),
    maxRows: '2',
  });
  expect(ordered.rows.map((r) => r.order_no)).toEqual(['O-1002', 'O-1001']);
  const grouped = await queryMysql({
    config: config!,
    sqlFile: resolve(dir, 'order-count.sql'),
  });
  expect(Number(grouped.rows[0].n)).toBe(3);
  await expect(
    queryMysql({
      config: config!,
      sqlFile: resolve(dir, 'order-all.sql'),
      maxRows: '2',
    }),
  ).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' });
});
