// Folding and search change only the view. Copy uses the original preview rows.
function createPreview($, icon, label) {
  const tree = $('#tree-text');
  const fold = $('#fold-btn');
  const find = $('#find-bar');
  const query = $('#query');
  const types = new Map([
    ['tsx', 'react'], ['jsx', 'react'], ['ts', 'ts'], ['js', 'js'], ['py', 'py'],
    ['css', 'hash'], ['scss', 'hash'], ['html', 'code'], ['json', 'braces'],
    ['svg', 'picture'], ['png', 'picture'], ['jpg', 'picture'], ['webp', 'picture'],
    ['gitignore', 'git'], ['md', 'md'],
  ]);
  let rows = [];
  let folded = new Set();
  let matches = [];
  let current = -1;

  function fileIcon(name) {
    const type = types.get(name.split('.').pop().toLowerCase()) || 'file';
    const badge = ['ts', 'js', 'py'].includes(type);
    const node = badge ? document.createElement('span') : icon(type);
    node.setAttribute('class', 'type ' + type);
    node.setAttribute('aria-hidden', 'true');
    return node;
  }

  function renderVisibility() {
    let hiddenBelow = Infinity;
    let branches = 0;
    let closed = 0;
    for (const row of rows) {
      if (row.depth <= hiddenBelow) hiddenBelow = Infinity;
      row.node.hidden = row.depth > hiddenBelow;
      if (!row.branch) continue;
      branches++;
      const collapsed = folded.has(row.key) && !query.value;
      row.title.setAttribute('aria-expanded', String(!collapsed));
      if (collapsed) {
        closed++;
        if (!row.node.hidden) hiddenBelow = row.depth;
      }
    }
    fold.disabled = !branches || !!query.value;
    label(fold, closed ? 'Expand all' : 'Collapse all', closed ? 'unfold' : 'fold');
  }

  fold.onclick = () => {
    folded = folded.size ? new Set() : new Set(rows.filter(row => row.branch).map(row => row.key));
    renderVisibility();
  };

  function draw(data, keepPosition) {
    const fragment = document.createDocumentFragment();
    const ancestors = [];
    let source = 0;
    const previous = keepPosition ? folded : new Set();
    folded = new Set();
    matches = [];
    current = -1;
    rows = data.map(({ text, kind, depth }, index) => {
      const node = document.createElement('div');
      node.className = 'line ' + kind;
      node.dataset.number = index + 1;
      const entry = kind === 'folder' || kind === 'file';
      const branch = data[index + 1]?.depth > depth;
      const prefix = text.slice(0, depth * 4);
      const name = text.slice(prefix.length, -1);
      ancestors.length = depth;
      ancestors.push(name);
      if (kind === 'folder' && depth === 0) source++;
      const key = branch ? JSON.stringify([source, ...ancestors]) : null;
      if (previous.has(key)) folded.add(key);
      const title = document.createElement(branch ? 'button' : 'span');
      title.className = 'line-title';
      if (branch) {
        title.onclick = () => {
          if (query.value) closeFind();
          if (folded.has(key)) folded.delete(key);
          else folded.add(key);
          renderVisibility();
        };
        const arrow = icon('down');
        arrow.setAttribute('class', 'caret');
        title.append(arrow);
      }
      if (prefix) {
        const guide = document.createElement('span');
        guide.className = 'guide';
        for (let offset = 0; offset < prefix.length; offset += 4) {
          const part = document.createElement('span');
          part.className = { '│': 'stem', '├': 'fork', '└': 'end' }[prefix[offset]] || '';
          part.textContent = prefix.slice(offset, offset + 4);
          guide.append(part);
        }
        node.append(guide);
      }
      if (entry) title.append(kind === 'folder' ? icon('folder') : fileIcon(name));
      const value = document.createElement('span');
      value.textContent = name;
      title.append(value);
      node.append(title);
      fragment.append(node);
      return { text, depth, name, node, title, value, key, branch };
    });
    tree.replaceChildren(fragment);
    tree.hidden = !rows.length;
    $('#find-btn').disabled = !rows.length;
    if (!rows.length) closeFind();
    if (!keepPosition) tree.scrollTo(0, 0);
    search();
  }

  function highlight(index) {
    const old = matches[current];
    if (old) {
      old.row.value.textContent = old.row.name;
      old.row.node.classList.remove('active-match');
    }
    current = matches.length ? (index + matches.length) % matches.length : -1;
    $('#previous').disabled = $('#next').disabled = current === -1;
    $('#results').textContent = !query.value ? '' : current === -1 ? 'No matches' :
      (current + 1) + ' / ' + matches.length;
    if (current === -1) return;
    const { row, start, end } = matches[current];
    const mark = document.createElement('mark');
    mark.textContent = row.name.slice(start, end);
    row.value.replaceChildren(row.name.slice(0, start), mark, row.name.slice(end));
    row.node.classList.add('active-match');
    mark.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function search() {
    const old = matches[current];
    if (old) {
      old.row.value.textContent = old.row.name;
      old.row.node.classList.remove('active-match');
    }
    matches = [];
    current = -1;
    renderVisibility();
    if (query.value) {
      const pattern = new RegExp(query.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
      for (const row of rows) {
        for (const match of row.name.matchAll(pattern)) {
          matches.push({ row, start: match.index, end: match.index + match[0].length });
        }
      }
    }
    highlight(0);
  }

  function openFind() {
    if (!rows.length) return;
    find.hidden = false;
    query.focus();
    query.select();
  }
  function closeFind() {
    if (find.hidden) return;
    find.hidden = true;
    query.value = '';
    search();
    $('#find-btn').focus();
  }
  $('#find-btn').onclick = () => find.hidden ? openFind() : closeFind();
  $('#close-find').onclick = closeFind;
  $('#next').onclick = () => highlight(current + 1);
  $('#previous').onclick = () => highlight(current - 1);
  query.oninput = search;
  query.onkeydown = event => {
    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      highlight(current + (event.shiftKey ? -1 : 1));
    }
  };
  return { draw, openFind, closeFind, text: () => rows.map(row => row.text).join('') };
}
