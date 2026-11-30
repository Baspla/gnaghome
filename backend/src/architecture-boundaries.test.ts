import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import ts from 'typescript';

const root = resolve(import.meta.dir, '../..');
const backend = resolve(root, 'backend');
const frontend = resolve(root, 'frontend');

function sourceFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = resolve(directory, entry.name);
        if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourceFiles(path);
        return /\.(?:ts|js|svelte)$/.test(entry.name) ? [path] : [];
    });
}

describe('workspace boundaries', () => {
    it('does not import frontend implementation in backend tests', () => {
        const violations: string[] = [];
        for (const file of sourceFiles(resolve(backend, 'src')).filter((path) => path.endsWith('.test.ts'))) {
            const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
            const checkSpecifier = (specifier: string) => {
                const target = resolve(file, '..', specifier);
                if (specifier === '@gnaghome/frontend' || specifier.startsWith('@gnaghome/frontend/')
                    || specifier === '$lib' || specifier.startsWith('$lib/')
                    || target === frontend || target.startsWith(`${frontend}/`)) {
                    violations.push(`${relative(root, file)}: ${specifier}`);
                }
            };
            const visit = (node: ts.Node): void => {
                if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
                    && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
                    checkSpecifier(node.moduleSpecifier.text);
                }
                if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
                    || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
                    && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
                    checkSpecifier(node.arguments[0].text);
                }
                ts.forEachChild(node, visit);
            };
            visit(source);
        }
        expect(violations).toEqual([]);
    });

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