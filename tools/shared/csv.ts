/** 解析后的一行，键为表头名，值为去除首尾空白的字符串。 */
export type CsvRow = Record<string, string>;

/**
 * 解析 CSV 文本（RFC 4180 子集）：支持 UTF-8 BOM、CRLF/LF、双引号包裹字段与转义引号。
 * 空行会被忽略；列数与表头不一致时抛出异常，并指出第几条记录出错。
 */
export function parseCsv(text: string, sourceName = 'csv'): CsvRow[] {
    const source = text.replace(/^﻿/, '');
    const records: string[][] = [];
    let row: string[] = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < source.length; i++) {
        const ch = source[i];

        if (inQuotes) {
            if (ch === '"') {
                if (source[i + 1] === '"') {
                    field += '"';
                    i += 1;
                } else {
                    inQuotes = false;
                }
            } else {
                field += ch;
            }
            continue;
        }

        if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            row.push(field);
            field = '';
        } else if (ch === '\r') {
            // 忽略，CRLF 的 LF 会负责结束记录。
        } else if (ch === '\n') {
            row.push(field);
            records.push(row);
            row = [];
            field = '';
        } else {
            field += ch;
        }
    }

    if (inQuotes) {
        throw new Error(`${sourceName}: 存在未闭合的双引号`);
    }
    if (field !== '' || row.length > 0) {
        row.push(field);
        records.push(row);
    }

    const nonBlank = records.filter((cells) => !(cells.length === 1 && cells[0].trim() === ''));
    if (nonBlank.length === 0) {
        return [];
    }

    const header = nonBlank[0].map((name) => name.trim());
    if (new Set(header).size !== header.length) {
        throw new Error(`${sourceName}: 表头存在重复列名`);
    }

    return nonBlank.slice(1).map((cells, index) => {
        if (cells.length !== header.length) {
            throw new Error(
                `${sourceName}: 第 ${index + 1} 条数据有 ${cells.length} 列，表头有 ${header.length} 列`,
            );
        }
        const result: CsvRow = {};
        header.forEach((name, column) => {
            result[name] = cells[column].trim();
        });
        return result;
    });
}
