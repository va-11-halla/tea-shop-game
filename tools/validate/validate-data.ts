import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseGameConfig } from '../../assets/scripts/domain/config/parse';
import { validateConfig } from '../../assets/scripts/domain/config/validate';
import { loadRawTables } from '../shared/loadRawTables';

const root = process.cwd();
const { config, errors: parseErrors } = parseGameConfig(loadRawTables(root));
const errors = [...parseErrors, ...validateConfig(config)];

// 美术文件是否到位只作为警告：美术替换过程中允许先有映射、后有文件。
const warnings: string[] = [];
for (const [id, relativePath] of Object.entries(config.artMap)) {
    if (!existsSync(join(root, 'assets', 'resources', relativePath))) {
        warnings.push(`美术文件不存在：${id} -> assets/resources/${relativePath}`);
    }
}

if (warnings.length > 0) {
    console.warn(`提示（${warnings.length} 项，不阻断构建）：`);
    for (const warning of warnings) console.warn(`  - ${warning}`);
}

if (errors.length > 0) {
    console.error(`数据校验失败，共 ${errors.length} 项：`);
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
}

console.log(
    `数据校验通过：食材 ${config.ingredients.length}，甜品 ${config.dishes.length}，关卡 ${config.levels.length}`,
);
