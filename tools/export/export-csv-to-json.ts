import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseGameConfig } from '../../assets/scripts/domain/config/parse';
import { validateConfig } from '../../assets/scripts/domain/config/validate';
import { GENERATED_CONFIG_PATH, loadRawTables } from '../shared/loadRawTables';

const root = process.cwd();
const { config, errors: parseErrors } = parseGameConfig(loadRawTables(root));
const errors = [...parseErrors, ...validateConfig(config)];

if (errors.length > 0) {
    console.error(`导出已取消：数据存在 ${errors.length} 项错误，请先运行 npm run validate:data`);
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
}

const outputPath = join(root, GENERATED_CONFIG_PATH);
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
console.log(`已导出 ${GENERATED_CONFIG_PATH}`);
