import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseUnifiedDiff, unquote } from './diff-parser.ts';

test('parses modified file hunks with line numbers and missing newline', () => {
  const [file] = parseUnifiedDiff(
    [
      'diff --git a/src/a.ts b/src/a.ts',
      'index 1111111..2222222 100644',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,3 +1,3 @@ function x() {',
      ' one',
      '-two',
      '+TWO',
      ' three',
      '\\ No newline at end of file',
      '',
    ].join('\n'),
  );
  assert.equal(file.path, 'src/a.ts');
  assert.equal(file.status, 'modified');
  assert.equal(file.additions, 1);
  assert.equal(file.deletions, 1);
  assert.equal(file.hunks[0].section, 'function x() {');
  assert.deepEqual(
    file.hunks[0].lines.map((line) => [line.type, line.oldNo, line.newNo]),
    [
      ['context', 1, 1],
      ['del', 2, null],
      ['add', null, 2],
      ['context', 3, 3],
    ],
  );
  assert.equal(file.hunks[0].lines[3].noNewline, true);
});

test('parses renames, binary files, and paths with spaces', () => {
  const files = parseUnifiedDiff(
    [
      'diff --git a/old name.ts b/new name.ts',
      'similarity index 90%',
      'rename from old name.ts',
      'rename to new name.ts',
      'diff --git a/img.png b/img.png',
      'index 1111111..2222222 100644',
      'Binary files a/img.png and b/img.png differ',
      '',
    ].join('\n'),
  );
  assert.equal(files[0].status, 'renamed');
  assert.equal(files[0].oldPath, 'old name.ts');
  assert.equal(files[0].path, 'new name.ts');
  assert.equal(files[1].isBinary, true);
  assert.equal(files[1].path, 'img.png');
});

test('file hash ignores line-number shifts but changes with content', () => {
  const diff = (start: number, line: string) =>
    ['diff --git a/a b/a', '--- a/a', '+++ b/a', `@@ -${start},1 +${start},1 @@`, '-x', `+${line}`, ''].join('\n');
  assert.equal(parseUnifiedDiff(diff(1, 'y'))[0].hash, parseUnifiedDiff(diff(40, 'y'))[0].hash);
  assert.notEqual(parseUnifiedDiff(diff(1, 'y'))[0].hash, parseUnifiedDiff(diff(1, 'z'))[0].hash);
});

test('unquotes C-style git paths', () => {
  assert.equal(unquote('"a/caf\\303\\251 \\"x\\".txt"'), 'a/café "x".txt');
});
