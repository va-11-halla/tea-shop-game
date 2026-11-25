import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../../tools/shared/csv';

test('parseCsv 处理 BOM、CRLF 与引号内逗号', () => {
    const rows = parseCsv('﻿id,name\r\na,"x, y"\r\n', 'demo.csv');
    assert.deepEqual(rows, [{ id: 'a', name: 'x, y' }]);
});

test('parseCsv 处理转义双引号', () => {
    const rows = parseCsv('id,name\na,"say ""hi"""\n', 'demo.csv');
    assert.equal(rows[0].name, 'say "hi"');
});

test('parseCsv 列数不一致时报告具体行号', () => {
    assert.throws(() => parseCsv('a,b\n1\n', 'demo.csv'), /第 1 条数据/);
});

test('parseCsv 拒绝重复表头', () => {
    assert.throws(() => parseCsv('a,a\n1,2\n', 'demo.csv'), /重复列名/);
});
