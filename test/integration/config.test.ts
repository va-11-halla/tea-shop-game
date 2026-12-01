import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGameConfig } from '../../assets/scripts/domain/config/parse';
import { validateConfig } from '../../assets/scripts/domain/config/validate';
import { loadRawTables } from '../../tools/shared/loadRawTables';

const root = process.cwd();

test('原始表可解析且通过全部引用校验', () => {
    const { config, errors: parseErrors } = parseGameConfig(loadRawTables(root));
    assert.deepEqual(parseErrors, []);
    assert.deepEqual(validateConfig(config), []);
});

test('校验能发现引用不存在的食材', () => {
    const { config } = parseGameConfig(loadRawTables(root));
    config.dishes[0].sequence.push('no_such_ingredient');
    const errors = validateConfig(config);
    assert.ok(errors.some((e) => e.includes('no_such_ingredient')));
});

test('甜品写错工位时，解析阶段就报错', () => {
    const tables = loadRawTables(root);
    tables.dishes[0] = { ...tables.dishes[0], station: 'oven' };
    const { errors } = parseGameConfig(tables);
    assert.ok(errors.some((e) => e.includes('station')), `应当报 station 非法（实得 ${errors.join('；')}）`);
});

test('甜品缺工位列时报错，不会静默当成某个台', () => {
    const tables = loadRawTables(root);
    const row = { ...tables.dishes[1] };
    delete row.station;
    tables.dishes[1] = row;
    const { errors } = parseGameConfig(tables);
    assert.ok(errors.some((e) => e.includes('station')));
});
