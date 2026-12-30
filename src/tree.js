const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { createWriteStream, createReadStream } = require('node:fs');
const { createInterface } = require('node:readline');

const pathKey = value => process.platform === 'win32' ? value.toLowerCase() : value;
const unique = values => [...new Map(values.map(value => [pathKey(value), value])).values()];

function inside(root, file) {
  const relative = path.relative(root, file);
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function normalizeConfig(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected a JSON configuration object.');
  function list(key) {
    const values = input[key] === undefined ? [] : input[key];
    if (!Array.isArray(values) || values.some(s => typeof s !== 'string' || !s.trim() || s.includes('\0'))) {
      throw new Error('Invalid list in configuration: ' + key);
    }
    return values;
  }
  if (input.output_directory !== undefined && typeof input.output_directory !== 'string') {
    throw new Error('Invalid output folder.');
  }
  const depth = input.max_depth ?? 0;
  if (!Number.isInteger(depth) || depth < 0 || depth > 99) throw new Error('Depth must be an integer from 0 to 99.');
  const format = input.format ?? 'txt';
  if (!['txt', 'md'].includes(format)) throw new Error('Format must be txt or md.');
  for (const key of ['folders_only', 'hide_hidden', 'skip_dependencies']) {
    if (input[key] !== undefined && typeof input[key] !== 'boolean') throw new Error('Expected a boolean for ' + key);
  }
  const directories = unique(list('directories').map(dir => path.resolve(dir)));
  const blocked = list('blocked_paths').flatMap(item =>
    path.isAbsolute(item) ? [path.resolve(item)] : directories.map(dir => path.resolve(dir, item))
  );
  return {
    directories,
    blocked_paths: unique(blocked.filter(item => directories.some(dir => inside(dir, item)))),
    allowed_extensions: [...new Set(list('allowed_extensions').map(ext => '.' + ext.trim().toLowerCase().replace(/^\./, '')))],
    output_directory: input.output_directory ? path.resolve(input.output_directory) : '',
    live_monitoring: input.live_monitoring === true,
    max_depth: depth,
    format,
    folders_only: input.folders_only === true,
    hide_hidden: input.hide_hidden === true,
    skip_dependencies: input.skip_dependencies === true,
  };
}

const rootLabel = dir => path.basename(dir) || dir.replace(/[:\\/]/g, '') || 'root';

function outputFiles(config) {
  if (!config.output_directory) return [];
  const used = new Set();
  return config.directories.map(dir => {
    const base = rootLabel(dir);
    const suffix = '_tree.' + config.format;
    let name = base + suffix;
    let i = 2;
    while (used.has(name.toLowerCase())) name = base + '_' + i++ + suffix;
    used.add(name.toLowerCase());
    return path.join(config.output_directory, name);
  });
}

const previewLimit = 128 * 1024;
const closingFence = { kind: 'fence', depth: 0, text: '```\n' };
async function* contents(file, preview) {
  const input = createReadStream(file, preview ? { end: previewLimit } : {});
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of lines) yield line;
  } catch (error) {
    yield '[Cannot read file: ' + error.message + ']';
  } finally {
    lines.close();
    input.destroy();
  }
}

const dependencies = new Set(['node_modules', 'vendor', '.venv', '__pycache__']);
const displayName = name => name.replaceAll('\r', '\\r').replaceAll('\n', '\\n');

function treeReader(config, ignored, preview, sample) {
  const skip = new Set(ignored.map(pathKey));
  const blocked = new Set(config.blocked_paths.map(pathKey));
  const extensions = new Set(config.allowed_extensions);
  async function* walk(dir, prefix, depth) {
    let entries;
    try {
      entries = sample ? sample.entries(dir) : await fs.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (!prefix) throw new Error('Cannot open ' + dir + ' (' + error.code + '). Check the source folder.');
      yield { kind: 'content', depth, text: prefix + '└── [Cannot read folder: ' + error.code + ']\n' };
      return;
    }
    const items = entries.filter(item => {
      if (config.folders_only && !item.isDirectory()) return false;
      if (config.hide_hidden && item.name.startsWith('.')) return false;
      if (config.skip_dependencies && item.isDirectory() && dependencies.has(item.name)) return false;
      return !skip.has(pathKey(path.join(dir, item.name)));
    });
    items.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const [index, item] of items.entries()) {
      const file = path.join(dir, item.name);
      const last = index === items.length - 1;
      const folder = item.isDirectory();
      const text = prefix + (last ? '└── ' : '├── ') + displayName(item.name) + (folder ? '/\n' : '\n');
      yield { kind: folder ? 'folder' : 'file', depth, text };
      if (blocked.has(pathKey(file))) continue;
      const indent = prefix + (last ? '    ' : '│   ');
      if (folder) {
        if (!config.max_depth || depth < config.max_depth) yield* walk(file, indent, depth + 1);
      }
      // List links by name without following them outside the chosen tree.
      else if (item.isFile() && extensions.has(path.extname(item.name).toLowerCase())) {
        const lines = sample ? sample.lines(file) : contents(file, preview);
        for await (const line of lines) {
          yield { kind: 'content', depth: depth + 1, text: indent + '    ' + line + '\n' };
        }
      }
    }
  }
  return async function* read(dir) {
    if (config.format === 'md') yield { kind: 'fence', depth: 0, text: '```text\n' };
    yield { kind: 'folder', depth: 0, text: displayName(rootLabel(dir)) + '/\n' };
    yield* walk(dir, '', 1);
    if (config.format === 'md') yield closingFence;
  };
}

async function previewTree(config, sample) {
  const read = treeReader(config, outputFiles(config), true, sample);
  const rows = [];
  let size = 0;
  for (const dir of config.directories) {
    const start = rows.length;
    for await (const row of read(dir)) {
      size += Buffer.byteLength(row.text);
      // Reserve space for the closing fence so a copied excerpt remains valid Markdown.
      const reserve = config.format === 'md' && row !== closingFence ? 1 : 0;
      if (rows.length + reserve >= 1500 || size + reserve * closingFence.text.length > previewLimit) {
        if (reserve && rows.length > start) {
          if (rows.length === start + 1) rows.pop();
          else rows.push(closingFence);
        }
        return { rows, partial: true };
      }
      rows.push(row);
    }
  }
  return { rows, partial: false };
}

async function writeTrees(config, ignoreTemp = () => {}) {
  const files = outputFiles(config);
  if (!config.directories.length || !files.length) throw new Error('Choose source and output folders first.');
  for (const dir of config.directories) {
    if (!(await fs.stat(dir)).isDirectory()) throw new Error('Not a folder: ' + dir);
  }
  for (const [index, dir] of config.directories.entries()) {
    const dest = files[index];
    const temp = path.join(config.output_directory, '.' + randomUUID() + '.tmp');
    ignoreTemp(temp);
    const read = treeReader(config, [...files, temp], false);
    async function* text() {
      for await (const row of read(dir)) yield row.text;
    }
    try {
      await pipeline(text(), createWriteStream(temp, { flags: 'wx' }));
      await fs.rename(temp, dest);
    } finally {
      await fs.rm(temp, { force: true });
    }
  }
  return files;
}

module.exports = { normalizeConfig, inside, pathKey, outputFiles, previewTree, writeTrees };
