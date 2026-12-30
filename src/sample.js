const path = require('node:path');
const { previewTree } = require('./tree');

// The example uses the real traversal and filters without reading any local files.
const project = {
  '.gitignore': 'node_modules/\ndist/',
  'README.md': '# Orbit\nA tiny dashboard for tracking launches.',
  'index.html': '<main id="root"></main>',
  'package.json': '{\n  "name": "orbit-app",\n  "private": true\n}',
  'public/logo.svg': '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>',
  'src/App.tsx': 'export function App() {\n  return <h1>Orbit</h1>\n}',
  'src/components/Header.tsx': 'export const Header = () => <header>Orbit</header>',
  'src/components/LaunchCard.tsx': 'export const LaunchCard = () => <article>Next launch</article>',
  'src/main.tsx': 'import { App } from "./App"\nimport "./styles.css"',
  'src/styles.css': 'body { margin: 0 }',
  'src/utils/date.ts': 'export const today = () => new Date().toISOString()',
  'tsconfig.json': '{ "compilerOptions": { "strict": true } }',
  'vite.config.ts': 'export default { server: { port: 5173 } }',
};

function samplePreview(config) {
  const root = 'orbit-app';
  const relative = file => path.relative(root, file).split(path.sep).join('/');
  const sample = {
    entries(dir) {
      const prefix = dir === root ? '' : relative(dir) + '/';
      const names = new Set(Object.keys(project).filter(key => key.startsWith(prefix))
        .map(key => key.slice(prefix.length).split('/')[0]));
      return Array.from(names, name => {
        const file = Object.hasOwn(project, prefix + name);
        return { name, isDirectory: () => !file, isFile: () => file };
      });
    },
    lines: file => project[relative(file)].split('\n'),
  };
  return previewTree({ ...config, directories: [root], blocked_paths: [], output_directory: '' }, sample);
}

module.exports = { samplePreview };
