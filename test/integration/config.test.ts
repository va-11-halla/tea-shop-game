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
    config.drinks[0].sequence.push('no_such_ingredient');
    const errors = validateConfig(config);
    assert.ok(errors.some((e) => e.includes('no_such_ingredient')));
});

test('校验能发现需烹饪却未指定工位的食材', () => {
    const { config } = parseGameConfig(loadRawTables(root));
    const pearl = config.ingredients.find((i) => i.id === 'pearl_raw');
    assert.ok(pearl);
    pearl.station = 'none';
    assert.ok(validateConfig(config).some((e) => e.includes('station 不能为 none')));
});
