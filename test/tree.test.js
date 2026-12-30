const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const execFile = require('node:util').promisify(require('node:child_process').execFile);
const { inside, normalizeConfig, previewTree, writeTrees } = require('../src/tree');

async function project(t) {
  const temp = await fs.realpath(os.tmpdir());
  const base = await fs.mkdtemp(path.join(temp, 'code-tree-test-'));
  t.after(async () => {
    const target = await fs.realpath(base);
    if (path.dirname(target) === temp && path.basename(target).startsWith('code-tree-test-')) {
      await fs.rm(target, { recursive: true, force: true });
    }
  });
  const root = path.join(base, 'project');
  await fs.mkdir(root);
  const config = normalizeConfig({ directories: [root], output_directory: base });
  return { root, base, config };
}

const text = preview => preview.rows.map(row => row.text).join('');

test('presets normalize extensions and never treat sibling names as descendants', () => {
  const root = path.resolve('demo');
  const config = normalizeConfig({
    directories: [root, root + path.sep],
    blocked_paths: ['build', root, root + '-old', '../sibling'],
    allowed_extensions: ['JS', '.js', 'py'],
  });
  assert.deepEqual(config.directories, [root]);
  assert.deepEqual(config.blocked_paths, [path.join(root, 'build')]);
  assert.deepEqual(config.allowed_extensions, ['.js', '.py']);
  assert.equal(inside(root, path.join(root + '-copy', 'file')), false);
  assert.throws(() => normalizeConfig({ directories: 'demo' }), /Invalid list/);
  assert.throws(() => normalizeConfig({ blocked_paths: [null] }), /Invalid list/);
});

test('preview and export preserve indentation, skip blocked contents and omit unselected text', async t => {
  const { root, config } = await project(t);
  const build = path.join(root, 'build');
  await fs.mkdir(build);
  await fs.writeFile(path.join(build, 'hidden.js'), 'hidden');
  await fs.writeFile(path.join(root, 'app.JS'), 'one\r\n  two\n');
  await fs.writeFile(path.join(root, 'readme.md'), 'unselected');
  const blocked = path.join(root, 'skip.js');
  await fs.writeFile(blocked, 'blocked');
  config.blocked_paths = [build, blocked];
  config.allowed_extensions = ['.js'];
  const preview = await previewTree(config);
  assert.equal(preview.partial, false);
  assert.equal(text(preview), 'project/\n├── app.JS\n│       one\n│         two\n├── build/\n├── readme.md\n└── skip.js\n');
  const [file] = await writeTrees(config);
  assert.equal(await fs.readFile(file, 'utf8'), text(preview));
});

test('regenerating inside the source does not include output or temporary files', async t => {
  const { root, config } = await project(t);
  config.output_directory = root;
  config.allowed_extensions = ['.txt'];
  await fs.writeFile(path.join(root, 'input.txt'), 'only once');
  await writeTrees(config);
  const [file] = await writeTrees(config);
  const expected = 'project/\n└── input.txt\n        only once\n';
  assert.equal(await fs.readFile(file, 'utf8'), expected);
  assert.equal(text(await previewTree(config)), expected);
});

test('same-named folders produce separate files', async t => {
  const { root, base, config } = await project(t);
  const second = path.join(base, 'other', 'project');
  await fs.mkdir(second, { recursive: true });
  await fs.writeFile(path.join(root, 'first'), '');
  await fs.writeFile(path.join(second, 'second'), '');
  config.directories.push(second);
  const files = await writeTrees(config);
  assert.equal(new Set(files).size, 2);
  assert.match(await fs.readFile(files[0], 'utf8'), /first/);
  assert.match(await fs.readFile(files[1], 'utf8'), /second/);
});

test('long previews are marked as partial and exports still include the last line', async t => {
  const { root, config } = await project(t);
  config.allowed_extensions = ['.txt'];
  const file = path.join(root, 'large.txt');
  for (const input of ['line\n'.repeat(2200), 'a'.repeat(200000)]) {
    await fs.writeFile(file, input + 'last line');
    const preview = await previewTree(config);
    assert.ok(preview.partial);
    assert.doesNotMatch(text(preview), /last line/);
    const [output] = await writeTrees(config);
    assert.match(await fs.readFile(output, 'utf8'), /last line\n$/);
    const markdown = await previewTree({ ...config, format: 'md' });
    assert.ok(markdown.partial);
    assert.ok(markdown.rows.length <= 1500 && Buffer.byteLength(text(markdown)) <= 128 * 1024);
    assert.ok(text(markdown).endsWith('\n```\n'));
  }
});

test('errors opening sources and writing outputs reach the caller', async t => {
  const { base, config } = await project(t);
  config.output_directory = path.join(base, 'missing');
  await assert.rejects(writeTrees(config), /ENOENT/);
  config.directories = [config.output_directory];
  await assert.rejects(previewTree(config), /Cannot open/);
});

test('filters prune subtrees before calculating connectors and depth starts at the source', async t => {
  const { root, config } = await project(t);
  for (const name of ['.git', 'src/node_modules', 'src/nested', 'vendor', 'src/.venv']) {
    await fs.mkdir(path.join(root, name), { recursive: true });
    await fs.writeFile(path.join(root, name, 'secret.txt'), 'secret');
  }
  await fs.writeFile(path.join(root, 'src', '.env'), '');
  await fs.writeFile(path.join(root, 'src', 'demo.txt'), 'demo');
  const filtered = { ...config, max_depth: 2, hide_hidden: true, skip_dependencies: true, allowed_extensions: ['.txt'] };
  const preview = await previewTree(filtered);
  assert.deepEqual(preview.rows.map(row => row.depth), [0, 1, 2, 3, 2]);
  assert.equal(text(preview), 'project/\n└── src/\n    ├── demo.txt\n    │       demo\n    └── nested/\n');
  const [file] = await writeTrees(filtered);
  assert.equal(await fs.readFile(file, 'utf8'), text(preview));
  assert.equal(text(await previewTree({ ...filtered, folders_only: true })),
    'project/\n└── src/\n    └── nested/\n');
  assert.match(text(await previewTree(config)), /secret.txt/);
});

test('Markdown exports have independent fences and omit their own output files', async t => {
  const { root, config } = await project(t);
  const second = path.join(root, 'other');
  await fs.mkdir(second);
  await fs.writeFile(path.join(second, 'README.md'), '```\nsample\n```');
  config.directories.push(second);
  config.format = 'md';
  config.allowed_extensions = ['.md'];
  config.output_directory = root;
  const files = await writeTrees(config);
  const output = await Promise.all(files.map(file => fs.readFile(file, 'utf8')));
  for (const tree of output) {
    assert.ok(tree.startsWith('```text\n') && tree.endsWith('\n```\n'));
    assert.match(tree, /sample/);
    assert.doesNotMatch(tree, /_tree\.md|\.tmp/);
  }
  assert.equal(text(await previewTree(config)), output.join(''));
});

test('CLI overrides a preset and uses the same filters and relative blocks as the preview', async t => {
  const { base, root } = await project(t);
  const cli = path.resolve(__dirname, '../src/cli.js');
  const preset = path.join(base, 'preset.json');
  await fs.mkdir(path.join(root, 'private'));
  await fs.writeFile(path.join(root, 'private', 'hidden.txt'), 'secret');
  await fs.writeFile(path.join(root, '.private'), '');
  await fs.writeFile(path.join(root, 'readme.txt'), 'visible');
  const input = {
    directories: [root], format: 'txt', blocked_paths: ['private'], allowed_extensions: ['txt'],
    output_directory: path.join(base, 'unused'),
  };
  await fs.writeFile(preset, JSON.stringify(input));
  await execFile(process.execPath, [cli, '-i', preset, '-o', '.', '--format', 'md', '--hide-hidden'], { cwd: base });
  const output = await fs.readFile(path.join(base, 'project_tree.md'), 'utf8');
  const config = normalizeConfig({ ...input, format: 'md', hide_hidden: true, output_directory: base });
  assert.equal(output, text(await previewTree(config)));
  assert.match(output, /visible/);
  assert.doesNotMatch(output, /secret|\.private/);
  await assert.rejects(execFile(process.execPath, [cli, '-i', preset, '--depth', '1.2']), /Invalid depth/);
});

test('old presets keep text defaults and invalid filter values are rejected', () => {
  const config = normalizeConfig({});
  assert.equal(config.format, 'txt');
  assert.equal(config.max_depth, 0);
  assert.equal(config.hide_hidden, false);
  assert.throws(() => normalizeConfig({ format: '../file' }), /Format/);
  assert.throws(() => normalizeConfig({ max_depth: -1 }), /Depth/);
  assert.throws(() => normalizeConfig({ folders_only: 'yes' }), /boolean/);
});
