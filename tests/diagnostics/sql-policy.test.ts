import { expect, it } from 'vitest';
import { validateSql } from '../../src/diagnostics/core/sql-policy';
it('参数绑定原样保留，添加结果行数哨兵上限', () => {
  const r = validateSql(
    'SELECT order_no,status FROM orders WHERE order_no = ?',
    ["x' OR 1=1 --"],
    100,
  );
  expect(r.params).toEqual(["x' OR 1=1 --"]);
  expect(r.sql).toMatch(/LIMIT 101$/i);
  expect(r.sql).toContain('?');
  expect(r.sql).not.toContain('OR 1=1');
});
it('原始排序、偏移和较小 LIMIT 保留，收紧大 LIMIT', () => {
  expect(
    validateSql('SELECT id FROM orders ORDER BY id DESC LIMIT 2,10', [], 100)
      .sql,
  ).toMatch(/ORDER BY `id` DESC LIMIT 2, 10$/i);
  expect(
    validateSql('SELECT id FROM orders ORDER BY id LIMIT 200', [], 100).sql,
  ).toMatch(/LIMIT 101$/i);
  expect(
    validateSql('SELECT id FROM orders ORDER BY id LIMIT 200 OFFSET 5', [], 100)
      .sql,
  ).toMatch(/LIMIT 101 OFFSET 5$/i);
});
it('允许聚合与 JOIN，禁止任意嵌套函数', () => {
  expect(
    validateSql(
      'SELECT o.id,COUNT(*) AS n FROM orders o LEFT JOIN items i ON o.id=i.id GROUP BY o.id HAVING COUNT(o.id)>0 ORDER BY o.id',
      [],
      100,
    ).sql,
  ).toContain('COUNT(*)');
});
it.each([
  'UPDATE orders SET status=1',
  'DELETE FROM orders',
  'SELECT * FROM orders',
  'SELECT id FROM orders FOR UPDATE',
  "SELECT id FROM orders INTO OUTFILE 'x'",
  'SELECT id FROM orders; SELECT id FROM orders',
  'SELECT id FROM orders;',
  'SELECT /*comment*/ id FROM orders',
  'SELECT id FROM orders --comment',
  'WITH c AS (SELECT id FROM orders) SELECT id FROM c',
  'SELECT id FROM orders UNION SELECT id FROM orders',
  'SELECT (SELECT id FROM orders) AS id',
  'SELECT @x',
  'SELECT @@version',
  'SELECT SLEEP(1)',
  'SELECT COUNT(SLEEP(1)) FROM orders',
  'SELECT load_file(?)',
  'SELECT id FROM orders WHERE id=database()',
  'SELECT id FROM orders LIMIT ?',
  'SELECT id FROM orders PROCEDURE ANALYSE()',
])('拒绝危险或不支持语句 %#', (sql) =>
  expect(() => validateSql(sql, [], 100)).toThrow(),
);
it('占位数量与参数类型预校验', () => {
  expect(() =>
    validateSql('SELECT id FROM orders WHERE id=?', [], 100),
  ).toThrow();
  expect(() => validateSql('SELECT id FROM orders', [1], 100)).toThrow();
  expect(() =>
    validateSql('SELECT id FROM orders WHERE id=?', [NaN], 100),
  ).toThrow();
});
