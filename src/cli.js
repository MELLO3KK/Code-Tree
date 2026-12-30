#!/usr/bin/env node

const { program } = require('commander');
const fs = require('node:fs/promises');
const path = require('node:path');
const { normalizeConfig, inside, writeTrees } = require('./tree');

program
  .name('directory-tree-generator')
  .description('Export directory trees as plain text or Markdown.')
  .version(require('../package.json').version)
  .option('-d, --directories <paths...>', 'Source folders')
  .option('-o, --output <directory>', 'Output folder (default: current folder)')
  .option('-e, --extensions <exts...>', 'Include text from matching files (e.g. .js .py)')
  .option('-b, --blocked <paths...>', 'List paths without their contents')
  .option('-r, --recursive', 'Generate recursively (default)')
  .option('-i, --import <file>', 'Import a JSON preset')
  .option('-f, --format <format>', 'Output format (txt or md)')
  .option('--depth <levels>', 'Maximum depth (1–99, or 0 for unlimited)')
  .option('--folders-only', 'Omit files')
  .option('--hide-hidden', 'Omit dotfiles and dot folders')
  .option('--skip-dependencies', 'Omit node_modules, vendor, .venv and __pycache__')
  .parse();

async function run(options) {
  const input = options.import ? JSON.parse(await fs.readFile(options.import, 'utf8')) : {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected a JSON configuration object.');
  if (options.depth !== undefined && !/^\d+$/.test(options.depth)) throw new Error('Invalid depth.');
  const config = normalizeConfig({
    ...input,
    directories: options.directories ?? input.directories,
    output_directory: options.output ?? input.output_directory,
    allowed_extensions: options.extensions ?? input.allowed_extensions,
    blocked_paths: options.blocked ?? input.blocked_paths,
    format: options.format ?? input.format,
    max_depth: options.depth === undefined ? input.max_depth : Number(options.depth),
    folders_only: options.foldersOnly ?? input.folders_only,
    hide_hidden: options.hideHidden ?? input.hide_hidden,
    skip_dependencies: options.skipDependencies ?? input.skip_dependencies,
  });
  if (!config.directories.length) throw new Error('Specify source folders with -d or a JSON preset.');
  // Also honor working-directory-relative blocks from older CLI invocations.
  for (const item of options.blocked ?? input.blocked_paths ?? []) {
    const file = path.resolve(item);
    if (config.directories.some(root => inside(root, file))) config.blocked_paths.push(file);
  }
  config.output_directory ||= process.cwd();
  for (const dir of config.directories) {
    if (!(await fs.stat(dir)).isDirectory()) throw new Error('Not a folder: ' + dir);
  }
  await fs.mkdir(config.output_directory, { recursive: true });
  for (const file of await writeTrees(config)) console.log('Generated: ' + file);
}

run(program.opts()).catch(error => {
  console.error('Error:', error.message);
  process.exitCode = 1;
});
