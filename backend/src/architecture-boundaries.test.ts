import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import ts from 'typescript';

const root = resolve(import.meta.dir, '../..');
const backend = resolve(root, 'backend');

function sourceFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = resolve(directory, entry.name);
        if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourceFiles(path);
        return /\.(?:ts|js|svelte)$/.test(entry.name) ? [path] : [];
    });
}

describe('workspace boundaries', () => {
    it('only imports the backend Eden app type from the frontend API client', () => {
        const violations: string[] = [];
        for (const file of [...sourceFiles(resolve(root, 'frontend/src')), ...sourceFiles(resolve(root, 'shared'))]) {
            const source = readFileSync(file, 'utf8');
            const imports = ts.preProcessFile(source, true, true).importedFiles;
            for (const { fileName } of imports) {
                const target = resolve(file, '..', fileName);
                if (fileName === '@gnaghome/backend' || fileName.startsWith('@gnaghome/backend/')
                    || fileName === '$backend' || fileName.startsWith('$backend/')
                    || target === backend || target.startsWith(`${backend}/`)) {
                    if (file === resolve(root, 'frontend/src/lib/api.ts')
                        && fileName === '../../../backend/src/index'
                        && imports.filter((item) => item.fileName === fileName).length === 1
                        && /^import type \{ App \} from ['"]\.\.\/\.\.\/\.\.\/backend\/src\/index['"];?$/m.test(source)) continue;
                    violations.push(`${relative(root, file)}: ${fileName}`);
                }
            }
        }
        expect(violations).toEqual([]);
    });
});