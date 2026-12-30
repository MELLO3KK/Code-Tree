// Run via npm run test:desktop. Use an isolated profile and fixture for all I/O.
const { app, dialog } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const temp = fs.realpathSync(os.tmpdir());
if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(temp, 'code-tree-desktop-'));
  try {
    require('node:child_process').execFileSync(require('electron'), [__filename, profile, ...process.argv.slice(2)],
      { stdio: 'inherit', timeout: 45000 });
  } finally {
    const target = fs.realpathSync(profile);
    if (path.dirname(target) === temp && path.basename(target).startsWith('code-tree-desktop-')) {
      fs.rmSync(target, { recursive: true, force: true, maxRetries: 5 });
    }
  }
  return;
}
const base = process.argv[2];
const root = path.join(base, 'fixture');
fs.mkdirSync(path.join(root, 'lib'), { recursive: true });
fs.writeFileSync(path.join(root, 'lib', 'code.js'), "console.log('<hello>')");
fs.writeFileSync(path.join(root, '.hidden'), '');
app.setPath('userData', base);
dialog.showOpenDialog = async (_, options) => ({
  filePaths: [options.title === 'Choose output folder' ? base : root],
});

async function verify(win) {
  const run = code => win.webContents.executeJavaScript(code);
  const waitFor = async code => {
    for (let retry = 0; retry < 100; retry++) {
      if (await run(code)) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('Timed out waiting for ' + code);
  };
  const click = id => run(`document.querySelector('${id}').click()`);
  const capture = async name => {
    if (!process.argv.includes('--capture')) return;
    await new Promise(resolve => setTimeout(resolve, name === 'sample' ? 950 : 350));
    const shot = await win.webContents.capturePage();
    fs.mkdirSync('dist', { recursive: true });
    fs.writeFileSync(path.join('dist', name + '.png'), shot.toPNG());
  };
  await waitFor('document.querySelector(".line.folder")');
  await run('document.fonts.ready.then(() => true)');
  assert.equal(await run('document.fonts.check("13px Inter")'), true);
  assert.equal(await run('document.querySelector(".drop-zone img").naturalWidth > 0'), true);
  await capture('sample');
  assert.equal(await run('document.querySelector("#sample").hidden'), false);
  const sample = await run('preview.text()');
  await click('#fold-btn');
  assert.equal(await run('document.querySelectorAll(".line:not([hidden])").length'), 1);
  assert.equal(await run('preview.text()'), sample);
  await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'f',ctrlKey:true}))");
  await run("document.activeElement.value = '.tsx'; document.activeElement.dispatchEvent(new Event('input'))");
  assert.equal(await run("document.querySelector('#results').textContent"), '1 / 4');
  await click('#previous');
  assert.equal(await run("document.querySelector('#results').textContent"), '4 / 4');
  await click('#close-find');
  assert.equal(await run('document.querySelectorAll(".line:not([hidden])").length'), 1);
  await click('#fold-btn');
  await click('#theme-btn');
  win.setContentSize(760, 540);
  await click('#filters-btn');
  assert.equal(await run("document.querySelector('#filters').getBoundingClientRect().height > 0"), true);
  assert.equal(await run("document.activeElement.id"), 'depth');
  await click('#hide_hidden');
  await waitFor("!preview.text().includes('.gitignore')");
  await capture('filters');
  await run("depth.value = 1; depth.dispatchEvent(new Event('change'))");
  await waitFor("!preview.text().includes('Header.tsx')");
  await run("depth.value = 0; depth.dispatchEvent(new Event('change'))");
  await waitFor("preview.text().includes('Header.tsx')");
  await click('#filters-btn');
  await click('#add-dir-btn');
  await waitFor("preview.text().startsWith('fixture/')");
  await click('#suggestions button');
  await waitFor("preview.text().includes('<hello>')");
  await click('[data-format=md]');
  await waitFor("preview.text().startsWith('```text')");
  await capture('source');
  await click('#generate-btn');
  await waitFor("!document.querySelector('#reveal-btn').hidden");
  const output = fs.readFileSync(path.join(base, 'fixture_tree.md'), 'utf8');
  assert.equal(output, await run('preview.text()'));
  assert.doesNotMatch(output, /\.hidden/);
  assert.match(output, /<hello>/);
  const loaded = new Promise(resolve => win.webContents.once('did-finish-load', resolve));
  win.reload();
  await loaded;
  await waitFor("preview.text().includes('<hello>')");
  assert.equal(await run('preview.text()'), output);
  console.log('Desktop preview, search, filters, Markdown export and persistence passed.');
}

app.once('browser-window-created', (_, win) => {
  win.webContents.on('console-message', (_, level, message) => {
    if (level >= 3) console.error(message);
  });
  win.webContents.once('did-finish-load', () => {
    verify(win).then(() => app.quit(), error => {
      console.error(error);
      app.exit(1);
    });
  });
});
if (process.argv.includes('--packaged')) {
  const version = require('../package.json').version;
  require(path.join(__dirname, '..', 'dist', version, 'win-unpacked', 'resources', 'app.asar', 'src', 'main.js'));
} else {
  require('../src/main');
}
