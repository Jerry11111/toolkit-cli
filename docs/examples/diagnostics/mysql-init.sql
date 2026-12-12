USE orders_test;
CREATE TABLE orders (order_no VARCHAR(32) PRIMARY KEY, status VARCHAR(16) NOT NULL);
INSERT INTO orders VALUES ('O-1001','PAID'), ('O-1002','UNPAID'), ('O-1003','PAID');
REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'orders_ro'@'%';
GRANT SELECT ON orders_test.* TO 'orders_ro'@'%';
