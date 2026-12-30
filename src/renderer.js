const api = window.electronAPI;
const $ = selector => document.querySelector(selector);
const entry = $('#ext-entry');
const monitor = $('#live-monitor-toggle');
const generate = $('#generate-btn');
const preview = createPreview($, icon, label);
const toast = $('#toast');
const settings = {
  directories: [], blocked_paths: [], allowed_extensions: [],
  live_monitoring: false, output_directory: '',
  format: 'txt', max_depth: 0, folders_only: false, hide_hidden: false, skip_dependencies: false,
};
let theme = 'dark';
let monitoring = false;
let previewVersion = 0;
let dismissTimer;

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', '#' + name);
  svg.append(use);
  return svg;
}

function label(button, text, symbol) {
  button.title = text;
  button.setAttribute('aria-label', text);
  button.querySelector('use').setAttribute('href', '#' + symbol);
}

function notify(message, error = false, reveal = false) {
  clearTimeout(dismissTimer);
  toast.classList.toggle('error', error);
  toast.querySelector('use').setAttribute('href', error ? '#block' : '#check');
  toast.querySelector('span').textContent = message;
  $('#reveal-btn').hidden = !reveal;
  toast.hidden = false;
  dismissTimer = setTimeout(() => { toast.hidden = true; }, error || reveal ? 8000 : 3800);
}
$('#toast .icon').onclick = () => { toast.hidden = true; };
$('#reveal-btn').onclick = () => {
  api.revealTree();
  toast.hidden = true;
};

function describe(error) {
  return error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}
function report(error) {
  notify(describe(error), true);
}

function persist() {
  api.setStoreData({ ...settings, theme }).catch(report);
}

function showTheme() {
  const light = theme === 'light';
  document.documentElement.classList.toggle('light', light);
  label($('#theme-btn'), light ? 'Switch to dark theme' : 'Switch to light theme', light ? 'moon' : 'sun');
}
$('#theme-btn').onclick = () => {
  theme = theme === 'dark' ? 'light' : 'dark';
  showTheme();
  persist();
};

function showMonitor() {
  monitor.checked = settings.live_monitoring;
  $('#monitor-info').textContent = monitoring ? 'Watching for changes to update saved trees.' :
    monitor.checked ? 'Monitoring starts after you generate a tree.' : 'Update saved trees when files change.';
}

async function syncMonitor() {
  if (!settings.live_monitoring) {
    monitoring = false;
    api.stopWatching();
  } else {
    try {
      monitoring = await api.startWatching();
    } catch (error) {
      monitorFailed(describe(error));
    }
  }
  showMonitor();
}
function monitorFailed(message) {
  settings.live_monitoring = false;
  monitoring = false;
  persist();
  showMonitor();
  notify('Monitoring stopped. ' + message, true);
}
monitor.onchange = () => {
  settings.live_monitoring = monitor.checked;
  persist();
  syncMonitor();
};
api.onMonitorUpdate(error => {
  if (error) monitorFailed(error);
  else updatePreview(true);
});

function count(number, noun) {
  return number + ' ' + noun + (number === 1 ? '' : 's');
}

function previewStatus(folders = 0, files = 0, partial = false) {
  $('#folders').textContent = count(folders, 'folder');
  $('#files').textContent = count(files, 'file');
  $('#partial').hidden = !partial;
  $('#copy-btn').title = partial ? 'Copy preview excerpt only' : 'Copy preview including folded text';
}

function showMessage(title, text) {
  preview.draw([]);
  $('#empty').hidden = false;
  $('#empty h3').textContent = title;
  $('#empty p').textContent = text;
  previewStatus();
}

async function updatePreview(keepPosition = false) {
  const version = ++previewVersion;
  $('#copy-btn').disabled = true;
  $('#refresh-btn').hidden = !settings.directories.length;
  $('#sample').hidden = !!settings.directories.length;
  const loading = setTimeout(() => {
    if (version === previewVersion && !keepPosition) showMessage('Building preview…', 'Reading your source folders.');
  }, 250);
  try {
    const { rows, partial } = await api.previewTree(settings);
    if (version !== previewVersion) return;
    const folders = rows.filter(row => row.kind === 'folder').length;
    const files = rows.filter(row => row.kind === 'file').length;
    $('#empty').hidden = true;
    preview.draw(rows, keepPosition);
    previewStatus(folders, files, partial);
    $('#copy-btn').disabled = false;
  } catch (error) {
    if (version === previewVersion) showMessage('Preview unavailable', describe(error));
  } finally {
    clearTimeout(loading);
  }
}

$('#refresh-btn').onclick = () => updatePreview(true);
$('#copy-btn').onclick = async () => {
  try {
    await navigator.clipboard.writeText(preview.text());
    notify($('#partial').hidden ? 'Preview copied to clipboard.' : 'Copied the partial preview. Generate to save the full tree.');
  } catch (error) {
    report(error);
  }
};
function expand(value) {
  closeFilters();
  document.body.classList.toggle('expanded', value);
  label($('#expand-btn'), value ? 'Restore layout (Esc)' : 'Expand preview', value ? 'shrink' : 'expand');
}
$('#expand-btn').onclick = () => expand(!document.body.classList.contains('expanded'));

function changed() {
  toast.hidden = true;
  api.clearExport();
  monitoring = false;
  persist();
  renderSettings();
  updatePreview();
}

const filters = $('#filters');
const filterButton = $('#filters-btn');
const flags = ['folders_only', 'hide_hidden', 'skip_dependencies'];
const depth = $('#depth');
for (let level = 1; level <= 99; level++) depth.add(new Option(count(level, 'level'), level));
depth.onchange = () => {
  settings.max_depth = Number(depth.value);
  changed();
};
for (const key of flags) {
  $('#' + key).onchange = event => {
    settings[key] = event.target.checked;
    changed();
  };
}
function closeFilters() {
  filters.hidden = true;
  filterButton.setAttribute('aria-expanded', 'false');
}
filterButton.onclick = () => {
  if (!filters.hidden) return closeFilters();
  filters.hidden = false;
  filterButton.setAttribute('aria-expanded', 'true');
  depth.focus();
};
for (const event of ['pointerdown', 'focusin']) {
  document.addEventListener(event, e => {
    if (!filters.contains(e.target) && !filterButton.contains(e.target)) closeFilters();
  });
}
$('#reset-filters').onclick = () => {
  settings.max_depth = 0;
  for (const key of flags) settings[key] = false;
  changed();
};
const formats = document.querySelectorAll('[data-format]');
for (const button of formats) {
  button.onclick = () => {
    if (settings.format === button.dataset.format) return;
    settings.format = button.dataset.format;
    changed();
  };
}

function removalButton(value, remove) {
  const button = document.createElement('button');
  button.className = 'icon';
  button.append(icon('x'));
  label(button, 'Remove ' + value, 'x');
  button.onclick = remove;
  return button;
}

function renderPaths(list, key) {
  const source = key === 'directories';
  list.replaceChildren();
  for (const file of settings[key]) {
    const item = document.createElement('li');
    const text = document.createElement('span');
    text.textContent = file;
    text.title = file;
    const remove = removalButton(file, async () => {
      settings[key] = settings[key].filter(p => p !== file);
      if (source) {
        settings.blocked_paths = await api.validatePaths(settings.blocked_paths, settings.directories);
      }
      changed();
    });
    item.append(icon(source ? 'folder' : 'block'), text, remove);
    list.append(item);
  }
}

async function addPaths(block, type, dropped) {
  if (block && !settings.directories.length) {
    $('#add-dir-btn').focus();
    notify('Add a source folder before blocking paths.', true);
    return;
  }
  const paths = dropped || await api.choosePaths(type);
  if (!paths.length) return;
  const valid = await api.validatePaths(paths, block ? settings.directories : null);
  const list = block ? settings.blocked_paths : settings.directories;
  const key = value => api.isWindows ? value.toLowerCase() : value;
  const previous = list.length;
  for (const file of valid) {
    if (!list.some(p => key(p) === key(file))) list.push(file);
  }
  if (list.length !== previous) changed();
  if (valid.length !== paths.length) {
    notify(block ? 'Skipped paths outside the source folders or equal to a source folder.' :
      'Only accessible folders can be added as sources.', true);
  } else if (list.length === previous) notify('Already in the list.');
}

$('#add-dir-btn').onclick = () => addPaths(false, 'folders').catch(report);
$('#block-folders').onclick = () => addPaths(true, 'folders').catch(report);
$('#block-files').onclick = () => addPaths(true, 'files').catch(report);

for (const area of [$('#sources'), $('#blocked')]) {
  area.ondragover = event => {
    event.preventDefault();
    area.classList.add('dragging');
  };
  area.ondragleave = event => {
    if (!area.contains(event.relatedTarget)) area.classList.remove('dragging');
  };
  area.ondrop = event => {
    event.preventDefault();
    area.classList.remove('dragging');
    const paths = Array.from(event.dataTransfer.files, file => api.droppedPath(file));
    addPaths(area.id === 'blocked', null, paths).catch(report);
  };
}
window.ondragover = window.ondrop = event => event.preventDefault();

function addExtensions(value) {
  const extensions = value.trim().split(/[\s,;]+/).filter(Boolean)
    .map(ext => '.' + ext.toLowerCase().replace(/^\./, ''));
  if (!extensions.length || extensions.some(ext => !/^\.[\p{L}\d_+#-]+$/u.test(ext))) {
    entry.focus();
    notify('Enter extensions like .js, .py or .txt.', true);
    return false;
  }
  const updated = [...new Set([...settings.allowed_extensions, ...extensions])];
  if (updated.length === settings.allowed_extensions.length) {
    notify('Already in the list.');
    return true;
  }
  settings.allowed_extensions = updated;
  changed();
  return true;
}

$('#ext-form').onsubmit = event => {
  event.preventDefault();
  if (addExtensions(entry.value)) entry.value = '';
  entry.focus();
};

function renderExtensions() {
  const list = $('#extensions-list');
  list.replaceChildren();
  for (const ext of settings.allowed_extensions) {
    const item = document.createElement('li');
    const button = removalButton(ext, () => {
      settings.allowed_extensions = settings.allowed_extensions.filter(current => current !== ext);
      changed();
    });
    button.className = '';
    button.prepend(ext);
    item.append(button);
    list.append(item);
  }
  const suggestions = $('#suggestions');
  suggestions.replaceChildren();
  for (const ext of ['.js', '.ts', '.py', '.json', '.md']) {
    if (settings.allowed_extensions.includes(ext)) continue;
    const button = document.createElement('button');
    button.append(icon('plus'), ext);
    label(button, 'Include ' + ext + ' file contents', 'plus');
    button.onclick = () => addExtensions(ext);
    suggestions.append(button);
  }
}

function renderSettings() {
  depth.value = settings.max_depth;
  for (const key of flags) $('#' + key).checked = settings[key];
  const active = flags.filter(key => settings[key]).length + Number(settings.max_depth > 0);
  $('#filter-count').textContent = active;
  $('#filter-count').hidden = !active;
  $('#reset-filters').disabled = !active;
  for (const button of formats) button.setAttribute('aria-pressed', button.dataset.format === settings.format);
  renderPaths($('#directories-list'), 'directories');
  renderPaths($('#blocked-paths-list'), 'blocked_paths');
  $('#source-count').textContent = settings.directories.length;
  renderExtensions();
  showMonitor();
  $('#destination').textContent = settings.output_directory || 'Choose when generating';
  $('#output-btn').title = settings.output_directory || 'Choose output folder';
  $('#clear-output').hidden = !settings.output_directory;
}

async function chooseOutput() {
  const [path] = await api.choosePaths('output');
  if (!path) return false;
  if (path !== settings.output_directory) {
    settings.output_directory = path;
    changed();
  }
  return true;
}
$('#output-btn').onclick = () => chooseOutput().catch(report);
$('#clear-output').onclick = () => {
  settings.output_directory = '';
  changed();
};

function commitInput() {
  if (!entry.value.trim()) return true;
  if (!addExtensions(entry.value)) return false;
  entry.value = '';
  return true;
}
$('#save-config-btn').onclick = async () => {
  try {
    if (commitInput() && await api.saveConfig(settings)) notify('Configuration saved.');
  } catch (error) { report(error); }
};
$('#load-config-btn').onclick = async () => {
  try {
    const config = await api.loadConfig();
    if (config) {
      entry.value = '';
      Object.assign(settings, config);
      changed();
      notify('Configuration loaded.');
    }
  } catch (error) { report(error); }
};

generate.onclick = async () => {
  if (!settings.directories.length) {
    expand(false);
    $('#add-dir-btn').focus();
    notify('Add a source folder to generate a tree.', true);
    return;
  }
  if (!commitInput()) return;
  try {
    if (!settings.output_directory && !await chooseOutput()) return;
    generate.disabled = true;
    closeFilters();
    filterButton.disabled = $('.formats').inert = true;
    $('aside').inert = $('nav').inert = $('.destination').inert = true;
    $('#generate-btn span').textContent = 'Generating…';
    if (await api.generateTree(settings)) {
      notify('Saved ' + count(settings.directories.length, 'tree') + '.', false, true);
      await syncMonitor();
      updatePreview(true);
    }
  } catch (error) {
    api.clearExport();
    monitoring = false;
    showMonitor();
    report(error);
  } finally {
    generate.disabled = false;
    filterButton.disabled = $('.formats').inert = false;
    $('aside').inert = $('nav').inert = $('.destination').inert = false;
    $('#generate-btn span').textContent = 'Generate tree';
  }
};

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    if (!filters.hidden) {
      closeFilters();
      filterButton.focus();
      return;
    }
    if (!$('#find-bar').hidden) return preview.closeFind();
    expand(false);
    toast.hidden = true;
  }
  if (!(event.ctrlKey || event.metaKey) || event.repeat || generate.disabled) return;
  if (event.key.toLowerCase() === 'f') {
    event.preventDefault();
    preview.openFind();
    return;
  }
  const target = { s: '#save-config-btn', o: '#load-config-btn', enter: '#generate-btn' }[event.key.toLowerCase()];
  if (target) {
    event.preventDefault();
    $(target).click();
  }
});

async function initialize() {
  try {
    const data = await api.getStoreData();
    theme = data.theme;
    delete data.theme;
    Object.assign(settings, data);
  } catch (error) { report(error); }
  showTheme();
  renderSettings();
  updatePreview();
}
initialize();
