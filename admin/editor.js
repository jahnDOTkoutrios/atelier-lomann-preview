(() => {
  'use strict';

  const preview = window.AtelierPreview;
  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
  const main = $('main');
  const more = $('#more-actions');
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[char]);
  const icon = name => '<svg aria-hidden="true"><use href="#' + name + '"/></svg>';
  const clone = value => structuredClone(value);
  const color = tag => ({Produkt:'#8162ff', Grafik:'#97b291', Szenografie:'#ff6262'})[tag] || '#161616';
  const swatch = tag => '<i class="swatch" style="background:' + color(tag) + '"></i>';
  const maxSize = 1024 ** 3;

  let session, site, demo = false, lastDraft, tab = 'projects', search = '', listY = 0;
  let busy = false, changed = false, uploading = 0, noticeTimer;

  const message = (text, duration = 4500) => {
    const region = $('#notice');
    clearTimeout(noticeTimer);
    region.textContent = text;
    region.hidden = !text;
    if (text && duration) noticeTimer = setTimeout(() => { region.hidden = true; }, duration);
  };
  function confirmAction(title, body, action) {
    const dialog = $('#confirm');
    $('h2', dialog).textContent = title;
    $('p', dialog).textContent = body;
    $('.primary', dialog).textContent = action;
    dialog.returnValue = 'no';
    dialog.showModal();
    return new Promise(resolve => dialog.addEventListener('close',
      () => resolve(dialog.returnValue === 'yes'), {once: true}));
  }
  async function mayLeave() {
    if (busy || uploading) { message('Please wait until the upload or save has finished.'); return false; }
    if (!changed) return true;
    return confirmAction('Discard changes?', 'Your edits have not been saved.', 'Discard');
  }
  window.addEventListener('beforeunload', event => {
    if (!changed && !busy && !uploading) return;
    event.preventDefault();
    event.returnValue = '';
  });

  async function request(action, data) {
    const init = {cache:'no-store', headers:{'Accept':'application/json'}};
    if (data !== undefined) {
      init.method = 'POST';
      init.headers['X-CSRF-Token'] = session.csrf;
      if (data instanceof FormData) init.body = data;
      else {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(data);
      }
    }
    const response = await fetch('api.php?action=' + action, init);
    const json = await response.json().catch(() => null);
    if (!response.ok || !json || json.error) {
      throw Object.assign(new Error(json?.error || 'Could not reach the editor. Please try again.'), {status:response.status});
    }
    return json;
  }

  function locked(msg) {
    main.innerHTML = '<section class="signin"><h2>Editor unavailable</h2><p class="subtle">' + esc(msg) +
      '</p><button class="button primary">Try again</button></section>';
    $('button', main).onclick = () => location.reload();
  }

  async function boot() {
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    try {
      const marker = await fetch('demo.json', {cache:'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null);
      demo = marker?.demo === true;
      if (!demo) {
        session = await request('status').catch(error => {
          if (!local) throw error;
          return null;
        });
        if (session?.configured) return session.authenticated ? openEditor(session.site) : login();
        if (!local) return locked('The editor needs a password before it can be used. Ask the site administrator to complete setup.');
        demo = true;
      }
      lastDraft = preview.read();
      if (lastDraft) return openEditor(JSON.parse(lastDraft));
      const response = await fetch('../content/site.json', {cache:'no-store'});
      if (!response.ok) throw new Error('Unable to load the project list.');
      openEditor(await response.json());
    } catch (error) { locked(error.message); }
  }
  function login() {
    site = null;
    changed = false;
    $('nav').hidden = more.hidden = $('#backup').hidden = true;
    main.innerHTML = '<form class="signin"><h1>Sign in</h1>' +
      '<label class="field"><span>Password</span><input type="password" required autocomplete="current-password" autofocus></label>' +
      '<p class="error" role="alert" hidden></p><button class="button primary">Sign in</button></form>';
    $('input', main).focus();
    $('form', main).onsubmit = async event => {
      event.preventDefault();
      const button = $('button', main);
      button.disabled = true;
      try {
        session = await request('login', {password:$('input', main).value});
        openEditor(session.site);
      } catch (error) {
        if (error.status === 401 || error.status === 403) session = await request('status').catch(() => session);
        $('.error', main).textContent = error.message;
        $('.error', main).hidden = false;
        button.disabled = false;
        $('input', main).select();
      }
    };
  }
  async function reauthenticate() {
    const dialog = document.createElement('dialog');
    dialog.innerHTML = '<form method="dialog"><h2>Sign in again</h2><p>Your edits are still here.</p>' +
      '<label class="field"><span>Password</span><input type="password" required autocomplete="current-password"></label>' +
      '<div class="buttons"><button class="button primary" value="yes">Sign in</button><button value="no" formnovalidate class="button">Cancel</button></div></form>';
    document.body.append(dialog);
    dialog.showModal();
    await new Promise(resolve => dialog.onclose = resolve);
    const password = $('input', dialog).value;
    dialog.remove();
    if (dialog.returnValue !== 'yes') throw new Error('Your changes are still unsaved.');
    const oldVersion = session.version;
    session = {...await request('status'), version:oldVersion};
    session = {...await request('login', {password}), version:oldVersion};
  }
  async function post(action, data) {
    try { return await request(action, data); }
    catch (error) {
      if (![401,403].includes(error.status)) throw error;
      await reauthenticate();
      return request(action, data);
    }
  }
  function openEditor(content) {
    if (!content || !Array.isArray(content.projects)) throw new Error('This copy of the project list is unreadable.');
    site = content;
    $('nav').hidden = more.hidden = $('#backup').hidden = false;
    $('#demo-badge').hidden = $('#reset').hidden = !demo;
    $('#logout').hidden = demo;
    showList();
  }
  async function save(next, verb = 'Saved') {
    if (busy || uploading) return;
    busy = true;
    main.inert = true;
    message('Saving…', 0);
    try {
      if (demo) {
        if (preview.read() !== lastDraft) throw new Error('Another tab saved changes. Reload to use the latest copy.');
        preview.save(next);
        lastDraft = preview.read();
      } else {
        const response = await post('save', {version:session.version, site:next});
        session.version = response.version;
      }
      site = next;
      showList(true);
      message(demo ? 'Preview saved in this browser.' : verb);
    } catch (error) {
      message(error.status === 409 ? 'Someone else saved first. Reload before editing the latest copy.' : error.message, 8500);
    } finally { busy = false; main.inert = false; }
  }

  document.addEventListener('click', event => {
    if (!event.target.closest('summary')) more.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
      if (more.open) more.open = false;
      else if (!busy && !uploading && event.target.type !== 'search') {
        const cancel = $('#select[aria-pressed=true]');
        if (cancel) { cancel.click(); cancel.focus(); }
      }
    }
  });
  $('#logout').onclick = async () => {
    if (!await mayLeave()) return;
    try { session = await request('logout', {}); login(); }
    catch (error) { message(error.message); }
  };
  $('#reset').onclick = async () => {
    if (busy || uploading || !await confirmAction('Reset local preview?', 'This removes all changes and uploaded files from this browser, including unsaved edits.', 'Reset')) return;
    try { await preview.reset(); changed = false; location.reload(); }
    catch (error) { message(error.message); }
  };
  for (const button of $$('nav button')) button.onclick = async () => {
    if (!await mayLeave()) return;
    tab = button.dataset.tab;
    search = '';
    showList();
  };
  $('.brand').onclick = event => {
    if (!site) return;
    event.preventDefault();
    $('[data-tab="projects"]').click();
  };

  const saveLabel = () => demo ? 'Save preview' : 'Publish';
  const client = project => project.credits?.find(c => /^(kunde|client)$/i.test(c.label))?.value;
  const pages = () => Object.keys(site.pages || {});
  const pageName = key => key.charAt(0).toUpperCase() + key.slice(1).replaceAll('-', ' ');

  function showList(restore = false) {
    changed = false;
    $('#preview').href = '../';
    document.title = pageName(tab) + ' · Atelier Lomann';
    for (const button of $$('nav button')) {
      if (button.dataset.tab === (tab === 'trash' ? 'projects' : tab)) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    if (tab === 'media') mediaLibrary(main);
    else if (tab === 'pages') {
      main.innerHTML = '<div class="toolbar"><h1>Pages<span class="count">' + pages().length + '</span></h1></div>' +
        '<section>' + pages().map(key => '<button class="page" data-key="' + esc(key) + '">' +
          esc(pageName(key)) + icon('arrow') + '</button>').join('') + '</section>';
      for (const button of $$('.page', main)) button.onclick = () => editPage(button.dataset.key);
    } else projects();
    window.scrollTo(0, restore ? listY : 0);
  }
  // Reconstruct the full order first so separate and partial restores keep their slots.
  async function moveProjects(ids, restoring) {
    if (!ids.size || busy || uploading) return;
    const entries = site.trash || [];
    const full = [...site.projects];
    for (const entry of [...entries].sort((a, b) => a.index - b.index)) {
      full.splice(entry.index, 0, entry.project);
    }
    const count = ids.size;
    const subject = count === 1 ? '“' + full.find(p => ids.has(p.id)).title + '”' : count + ' projects';
    const title = restoring ? 'Restore ' + subject + '?' : 'Move ' + subject + ' to Trash?';
    const detail = restoring ? 'Previous visibility settings will apply.' :
      (changed ? 'Unsaved edits will be discarded. ' : '') + 'You can restore from Trash. Media files will be kept.';
    if (!await confirmAction(title, detail, restoring ? 'Restore' : 'Move to Trash')) return;
    const deletedAt = new Date().toISOString();
    let trash;
    if (restoring) {
      trash = entries.filter(entry => !ids.has(entry.project.id));
    } else {
      const moved = [];
      full.forEach((project, index) => {
        if (ids.has(project.id)) moved.push({project, index, deletedAt,
          beforeId:full[index - 1]?.id ?? null, afterId:full[index + 1]?.id ?? null});
      });
      trash = [...moved, ...entries];
    }
    const excluded = new Set(trash.map(entry => entry.project.id));
    const projects = full.filter(project => !excluded.has(project.id));
    listY = scrollY;
    await save({...site, projects, trash}, (count === 1 ? 'Project' : count + ' projects') +
      (restoring ? ' restored' : ' moved to Trash'));
  }

  function projects() {
    const restoring = tab === 'trash';
    const trash = site.trash || [];
    const ordered = restoring ? trash.map(entry => entry.project) : [...site.projects];
    let selecting = restoring, anchor = null;
    const selected = new Set();
    main.innerHTML = '<div class="toolbar projects-toolbar"><div class="list-heading"><h1>' +
      (restoring ? 'Trash' : 'Projects') + '<span class="count"></span></h1>' +
      '<button id="switch-list">' + (restoring ? icon('back') + 'Projects' :
        icon('trash') + 'Trash' + (trash.length ? ' (' + trash.length + ')' : '')) + '</button></div>' +
      '<div class="tools"><label class="search">' + icon('search') +
      '<input type="search" placeholder="Search" aria-label="Search projects" value="' + esc(search) + '"></label>' +
      (restoring ? '' : '<button id="select" class="button" aria-pressed="false">Select</button>' +
        '<button id="add" class="button primary" aria-label="New project">' + icon('plus') + '<span>New project</span></button>') +
      '</div></div>' +
      '<div class="actions order-bar" hidden><p>Order changed</p><div class="buttons">' +
      '<button id="cancel" class="button">Cancel</button><button id="order" class="button active">' + saveLabel() +
      '</button></div></div>' +
      '<div class="actions bulk" hidden><label><input type="checkbox" id="select-all" aria-label="Select all visible projects">All</label>' +
      '<span role="status" id="selected-count"></span><button class="button" id="move-projects" disabled>' +
      (restoring ? 'Restore' : 'Move to Trash') + '</button></div>' +
      '<div class="row columns" aria-hidden="true"><span></span><span class="order">No.</span>' +
      '<span>Preview</span><span>Project</span><span class="tags">Categories</span><span></span></div><div id="rows"></div>';
    const rows = $('#rows'), query = $('input[type="search"]');
    const all = $('#select-all'), select = $('#select'), action = $('#move-projects');
    action.classList.toggle('discard', !restoring);
    $('#switch-list').onclick = async () => {
      if (!await mayLeave()) return;
      tab = restoring ? 'projects' : 'trash';
      search = '';
      showList();
    };
    function syncSelection() {
      const visible = $$('.row', rows);
      $('.bulk').hidden = !selecting || !visible.length;
      if (select) {
        select.disabled = changed || !ordered.length;
        select.textContent = selecting ? 'Cancel' : 'Select';
        select.setAttribute('aria-pressed', String(selecting));
        $('#add').hidden = selecting;
      }
      if (!selecting) return;
      all.checked = !!visible.length && selected.size === visible.length;
      all.indeterminate = selected.size > 0 && !all.checked;
      action.disabled = !selected.size;
      $('#selected-count').textContent = selected.size + ' selected';
      for (const row of visible) {
        const checked = selected.has(ordered[Number(row.dataset.index)].id);
        $('.pick', row).checked = checked;
        row.classList.toggle('selected', checked);
      }
    }
    function setSelected(row, value, range) {
      const visible = $$('.row', rows);
      const start = range && anchor ? visible.indexOf(anchor) : visible.indexOf(row);
      const end = visible.indexOf(row);
      for (const item of visible.slice(Math.min(start, end), Math.max(start, end) + 1)) {
        const id = ordered[Number(item.dataset.index)].id;
        if (value) selected.add(id);
        else selected.delete(id);
      }
      anchor = row;
      syncSelection();
    }
    if (select) select.onclick = () => {
      selecting = !selecting;
      render();
    };
    all.onchange = () => {
      anchor = null;
      selected.clear();
      if (all.checked) for (const row of $$('.row', rows)) selected.add(ordered[Number(row.dataset.index)].id);
      syncSelection();
    };
    action.onclick = () => moveProjects(new Set(selected), restoring);
    const position = i => String(i + 1).padStart(2, '0');
    if (!restoring) $('#add').onclick = async () => { if (await mayLeave()) editProject(-1); };
    query.oninput = () => { search = query.value; render(); };
    $('#order').onclick = () => { listY = scrollY; save({...site, projects:ordered}, 'Order published'); };
    $('#cancel').onclick = () => { listY = scrollY; showList(true); };

    function render() {
      // Selection is scoped to the visible search results.
      selected.clear();
      anchor = null;
      const term = search.trim().toLowerCase();
      rows.innerHTML = ordered.map((project, index) => {
        const {title, tags, year, credits} = project;
        const details = [client(project), year, project.inGrid === false && 'Hidden'].filter(v => v && v !== title).join(' · ');
        const haystack = [title, project.heading, project.description, ...tags, year, ...credits.map(c => c.value)].join(' ').toLowerCase();
        if (term && !haystack.includes(term)) return '';
        return '<div class="row" data-index="' + index + '">' +
          (selecting ? '<input class="pick" type="checkbox" aria-label="Select ' + esc(title) + '">' :
            '<button class="handle" aria-label="Reorder ' + esc(title) + '" title="Drag to reorder, or press ↑ or ↓" ' +
            (term ? 'disabled' : '') + '>' + icon('handle') + '</button>') +
          '<span class="order">' + position(index) + '</span>' +
          '<span class="thumb"><img alt="" loading="lazy" decoding="async"></span>' +
          (selecting ? '<span class="row-title">' : '<button class="row-title">') + esc(title) +
          (details ? '<small>' + esc(details) + '</small>' : '') + (selecting ? '</span>' : '</button>') +
          '<span class="tags">' + tags.map(tag => '<span>' + swatch(tag) + esc(tag) + '</span>').join('') + '</span>' +
          (selecting ? '' : icon('arrow')) + '</div>';
      }).join('');
      $('.count').textContent = rows.children.length;
      syncSelection();
      if (!rows.children.length) rows.innerHTML = '<p class="empty subtle">' + (term ? 'No matching projects.' : restoring ? 'Trash is empty.' : 'No projects yet.') + '</p>';
      for (const row of $$('.row', rows)) {
        const index = Number(row.dataset.index);
        const project = ordered[index];
        const image = $('img', row);
        const smallCover = project.coverSet?.original === project.image && project.coverSet?.[224];
        const thumb = smallCover || project.image || project.gallery?.find(p => !p.video && !isMovie(p.src))?.src || project.hero || '';
        if (thumb) source(thumb).then(url => { image.src = url; }).catch(() => image.hidden = true);
        image.onerror = () => image.hidden = true;
        if (selecting) {
          row.onclick = event => setSelected(row, !selected.has(project.id), event.shiftKey);
          continue;
        }
        if (project.animation) hoverPreview(row, project.animation);
        $('.row-title', row).onclick = async () => {
          if (await mayLeave()) editProject(site.projects.indexOf(project));
        };
        const handle = $('.handle', row);
        handle.onpointerdown = event => drag(event, row, index, '#rows .row', move);
        handle.onkeydown = event => {
          if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault();
          const to = index + (event.key === 'ArrowUp' ? -1 : 1);
          if (move(index, to)) $('.handle', rows.children[to]).focus();
        };
      }
    }
    // Match the portfolio hover without starting every loop while scrolling.
    function hoverPreview(row, path) {
      let timer, loop;
      row.onpointerenter = event => {
        if (event.pointerType !== 'mouse' || event.buttons || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        timer = setTimeout(async () => {
          const url = await source(path).catch(() => null);
          if (!url || !row.isConnected || !row.matches(':hover')) return;
          loop = document.createElement(isMovie(url) ? 'video' : 'img');
          if (loop.tagName === 'VIDEO') loop.playsInline = loop.muted = loop.loop = loop.autoplay = true;
          else loop.alt = '';
          loop.onerror = () => loop?.remove();
          loop.src = url;
          $('.thumb', row).append(loop);
        }, 180);
      };
      row.onpointerleave = () => {
        clearTimeout(timer);
        loop?.remove();
        loop = null;
      };
    }
    function move(from, to) {
      if (to === from || to < 0 || to >= ordered.length) return false;
      ordered.splice(to, 0, ordered.splice(from, 1)[0]);
      changed = ordered.some((project, i) => project !== site.projects[i]);
      $('.order-bar', main).hidden = !changed;
      render();
      return true;
    }
    render();
  }

  function drag(event, row, index, selector, move) {
    if (uploading || event.button !== 0 || !event.isPrimary) return;
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    row.classList.add('dragging');
    let target = index, indicator, frame, y = event.clientY;
    function update() {
      indicator?.classList.remove('before', 'after');
      indicator = document.elementFromPoint(row.getBoundingClientRect().left + 15, y)?.closest(selector);
      if (indicator) {
        const box = indicator.getBoundingClientRect();
        const after = y > box.top + box.height / 2;
        target = Number(indicator.dataset.index) + Number(after);
        if (target > index) target--;
        if (target !== index) indicator.classList.add(after ? 'after' : 'before');
      } else target = index;
      const amount = y < 70 ? -12 : y > innerHeight - 70 ? 12 : 0;
      if (amount) window.scrollBy(0, amount);
      frame = requestAnimationFrame(update);
    }
    function stop() {
      cancelAnimationFrame(frame);
      row.classList.remove('dragging');
      indicator?.classList.remove('before', 'after');
      handle.onpointermove = handle.onpointercancel = handle.onpointerup = null;
    }
    handle.onpointermove = e => { y = e.clientY; };
    handle.onpointerup = () => { stop(); move(index, target); };
    handle.onpointercancel = stop;
    update();
  }

  // Keep media paths relative to the site folder so FTP installs can move.
  const isMovie = url => /\.(mp4|m4v|mov|webm)(?:[?#]|$)/i.test(url);
  async function source(value) {
    if (preview.isLocal(value)) return preview.resolve(value);
    const url = new URL(value, preview.root);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Use a web link or a site path.');
    return url.href;
  }
  const mediaMeta = new Map();
  function remember(url, meta) {
    if (meta) mediaMeta.set(url, {...meta, src:url});
  }
  function bindVideo(data, value) {
    const meta = mediaMeta.get(value);
    delete data.ratio;
    delete data.videoMeta;
    if (meta) {
      data.videoMeta = {...meta};
      data.ratio = meta.width / meta.height;
    }
  }
  function uploadSummary(size, file, meta) {
    const format = bytes => bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MiB' : Math.ceil(bytes / 1024) + ' KiB';
    const result = size > file.size * 1.05 ? format(size) + ' → ' + format(file.size) : format(file.size);
    return result + (meta ? meta.loop ? ' · Silent loop' : meta.hasAudio ? ' · Sound kept' : ' · Silent film' : '');
  }
  async function sendFile(file, report, role = 'film') {
    if (file.size > (session?.maxFileBytes ?? maxSize)) throw new Error('Choose a file smaller than 1 GiB.');
    if (!demo && !session.maxUploadBytes) throw new Error('Uploads are disabled on this server.');
    if (!window.PortfolioMedia) throw new Error('Reload the editor before uploading files.');
    const prepared = await window.PortfolioMedia.prepare(file, role, report);
    const {meta, poster} = prepared;
    report('Uploading…');
    if (poster) meta.poster = await storeFile(poster, () => {});
    const url = await storeFile(prepared.file, n => report('Uploading · ' + n + '%'), meta);
    remember(url, meta);
    return {url, name:prepared.file.name, meta, summary:uploadSummary(file.size, prepared.file, meta)};
  }
  async function storeFile(file, progress, meta) {
    if (!file.size) throw new Error('Choose a non-empty media file.');
    if (file.size > (session?.maxFileBytes ?? maxSize)) throw new Error('Choose a file smaller than 1 GiB.');
    if (demo) return preview.upload(file, meta);
    const bytes = session.maxUploadBytes;
    if (!bytes) throw new Error('Uploads are disabled on this server.');
    const total = Math.ceil(file.size / bytes);
    const id = crypto.randomUUID().replaceAll('-', '');
    for (let i = 0; i < total; i++) {
      const data = new FormData();
      data.append('file', file.slice(i * bytes, (i + 1) * bytes), file.name);
      data.append('uploadId', id);
      data.append('total', total);
      data.append('index', i);
      if (meta && i === total - 1) data.append('videoMeta', JSON.stringify(meta));
      const result = await post('upload', data);
      if (result.url) return result.url;
      if (result.next !== i + 1) throw new Error('Upload interrupted. Please try again.');
      progress(Math.round(result.next / total * 100));
    }
    throw new Error('Choose a non-empty media file.');
  }
  function dirty() {
    changed = true;
    refreshPublish();
  }
  function refreshPublish() {
    const submit = $('#publish');
    if (submit) submit.disabled = uploading > 0 || !changed;
  }

  const thumbnail = url => site.projects.find(p => p.coverSet?.original === url)?.coverSet?.[224] || url;
  const imageTypes = '.jpg,.jpeg,.png,.webp,.gif,.avif';
  const videoTypes = '.mp4,.m4v,.webm,.mov';
  const mediaTypes = imageTypes + ',' + videoTypes;
  const accepts = (file, extensions) => extensions.split(',').includes('.' + file.name.split('.').pop().toLowerCase());
  function filename(url) {
    const name = url.split(/[?#]/)[0].split('/').pop() || url;
    try { return decodeURIComponent(name); } catch { return name; }
  }

  // Index original URLs, not generated thumbnails or temporary object URLs.
  // Multiple roles and projects can share the same file.
  function catalog(uploads) {
    const items = new Map();
    function add(url, owner, role, poster, name) {
      if (!url || typeof url !== 'string') return;
      if (!items.has(url)) {
        items.set(url, {url, name:name || filename(url), video:isMovie(url), uses:[]});
      }
      const item = items.get(url);
      if (owner) item.uses.push({owner, role});
      if (poster && poster !== url) item.poster ||= poster;
    }
    for (const file of uploads) {
      remember(file.url, file.meta);
      add(file.url, '', '', file.meta?.poster, file.name);
    }
    // Keep original media selectable and show which files a restore would use.
    const archived = (site.trash || []).map(({project}) => ({...project, title:project.title + ' · Trash'}));
    for (const p of [...site.projects, ...archived]) {
      add(p.image, p.title, 'Cover');
      add(p.animation, p.title, 'Hover', p.image);
      add(p.hero, p.title, 'Opening image');
      add(p.symbol, p.title, 'Symbol');
      p.gallery?.forEach((photo, i) => {
        add(photo.src, p.title, 'Gallery ' + (i + 1) + (photo.alt ? ' · ' + photo.alt : ''), p.image);
        if (photo.video && items.has(photo.src)) items.get(photo.src).video = true;
      });
    }
    for (const [page, sections] of Object.entries(site.pages)) {
      sections.forEach((section, i) => {
        const title = pageName(page) + ' · ' + (section.title || 'Section ' + (i + 1));
        add(section.image, title, 'Image');
        add(section.mobileImage, title, 'Phone image');
      });
    }
    for (const item of items.values()) {
      const meta = mediaMeta.get(item.url);
      item.kind = !item.video ? 'Image' : !meta ? 'Video' : meta.loop ? 'Silent loop' :
        meta.hasAudio ? 'Film with sound' : 'Silent film';
      if (meta) item.kind += ' · ' + (meta.duration < 1 ? '<1' : Math.round(meta.duration)) + ' s';
    }
    return [...items.values()];
  }

  function mediaDialog(kind) {
    const dialog = document.createElement('dialog');
    dialog.className = kind;
    dialog.setAttribute('aria-labelledby', kind + '-title');
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    return dialog;
  }

  async function inspectMedia(item) {
    const dialog = mediaDialog('inspect');
    dialog.innerHTML = '<div class="inspect-head"><h2 id="inspect-title">' + esc(item.name) + '</h2>' +
      '<button class="dismiss" aria-label="Close preview">' + icon('close') + '</button></div>' +
      '<div class="asset-frame"></div><div class="usage">' +
      (item.uses.length ? item.uses.map(use => '<div>' + esc(use.owner) + '<small>' + esc(use.role) + '</small></div>').join('')
        : 'Unused · Choose this file from the library in a project or page.') + '</div>';
    $('.dismiss', dialog).onclick = () => dialog.close();
    dialog.showModal();
    const frame = $('.asset-frame', dialog);
    const fail = () => { frame.textContent = 'Preview unavailable'; };
    try {
      const url = await source(item.url);
      if (!dialog.isConnected) return;
      const media = document.createElement(item.video ? 'video' : 'img');
      media.title = item.name;
      if (item.video) media.controls = media.playsInline = true;
      else media.alt = item.name;
      media.onerror = fail;
      media.src = url;
      frame.append(media);
    } catch { fail(); }
  }

  function chooseMedia(label, options) {
    if (busy || uploading) return;
    const dialog = mediaDialog('picker');
    mediaLibrary(dialog, {label, ...options});
    dialog.showModal();
  }

  async function mediaLibrary(host, {label, role = 'film', accept = mediaTypes, multiple = false, use} = {}) {
    const picking = !!use;
    const root = document.createElement('section');
    root.className = 'library';
    host.replaceChildren(root);
    const kinds = accept === mediaTypes ? [['all','All'],['image','Images'],['video','Videos']] :
      [accept === imageTypes ? ['image','Images'] : ['video','Videos']];
    const title = picking ? label : 'Media';
    root.innerHTML =
      '<div class="toolbar"><h1 id="picker-title">' + esc(title) + '<span class="count"></span></h1>' +
        '<div class="tools"><label class="search">' + icon('search') +
        '<input type="search" placeholder="Search" aria-label="Search media"></label>' +
        '<input type="file" class="library-files" accept="' + accept + '" multiple hidden>' +
        '<button class="button primary library-upload">' + icon('upload') + 'Upload</button></div>' +
        (picking ? '<button class="dismiss" aria-label="Cancel">' + icon('close') + '</button>' : '') +
      '</div>' +
      '<div class="library-filters">' +
        [...kinds,['uploads','Uploads'],['unused','Unused']].map(([key,text]) =>
          '<button type="button" data-filter="' + key + '">' + text + '</button>').join('') +
        '</div>' +
      '<div class="library-status" role="status">Loading media…</div>' +
      '<div class="library-scroll"><div class="library-grid"></div><button class="button show-more" hidden>Show more</button></div>' +
      (picking ? '<div class="selection"><span aria-live="polite"></span><button class="button active attach" disabled>' +
        (multiple ? 'Add to gallery' : 'Use file') + '</button></div>' : '');
    const input = $('.library-files', root), uploadButton = $('.library-upload', root);
    const query = $('input[type=search]', root), grid = $('.library-grid', root);
    const status = $('.library-status', root), moreFiles = $('.show-more', root);
    const selected = new Set();
    let filter = kinds[0][0], files = [], items = [], limit = 48, sending = false;
    const close = () => { if (!sending) host.close(); };
    if (picking) {
      $('.dismiss', root).onclick = close;
      host.oncancel = e => { if (sending) e.preventDefault(); };
      $('.attach', root).onclick = () => {
        if (!selected.size || sending) return;
        close();
        use([...selected]);
      };
    }
    function syncSelection() {
      if (!picking) return;
      const paths = [...selected];
      $('.selection span', root).textContent = multiple ? paths.length + ' selected' :
        (paths.length ? items.find(item => item.url === paths[0])?.name : 'Select one file');
      $('.attach', root).disabled = !paths.length || sending;
      for (const button of $$('.media-tile', grid)) {
        const index = paths.indexOf(button.dataset.url);
        button.setAttribute('aria-pressed', String(index >= 0));
        $('.marker', button).textContent = index < 0 ? '' : index + 1;
      }
    }
    function render() {
      const terms = query.value.trim().toLowerCase().split(/\s+/);
      const matches = items.filter(item => {
        if (accept === imageTypes && item.video || accept === videoTypes && !item.video) return false;
        if (filter === 'image' && item.video || filter === 'video' && !item.video) return false;
        if (filter === 'uploads' && !item.uploaded || filter === 'unused' && item.uses.length) return false;
        const text = [item.name, item.url, item.kind, ...item.uses.flatMap(u => [u.owner,u.role])].join(' ').toLowerCase();
        return terms.every(term => text.includes(term));
      });
      for (const button of $$('[data-filter]', root)) button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
      $('.count', root).textContent = matches.length;
      grid.replaceChildren();
      if (!matches.length) grid.innerHTML = '<p class="empty subtle">No matching files.</p>';
      for (const item of matches.slice(0, limit)) {
        const tile = document.createElement('button');
        const first = item.uses[0];
        const name = first && !item.uploaded ? first.owner : item.name;
        const detail = first ? first.role + (item.uses.length > 1 ? ' +' + (item.uses.length - 1) : '') : 'Unused';
        tile.className = 'media-tile';
        tile.dataset.url = item.url;
        tile.title = item.name + ' · ' + item.kind;
        tile.innerHTML = '<span class="media-thumb">' + (item.video ? '<span class="play">' + icon('play') + '</span>' : '') +
          '<span class="marker"></span></span><span class="media-name">' + esc(name) + '</span>' +
          '<small>' + esc(item.kind) + ' · ' + esc(detail) + '</small>';
        tile.onclick = () => {
          if (!picking) return inspectMedia(item);
          if (selected.has(item.url)) selected.delete(item.url);
          else {
            if (!multiple) selected.clear();
            selected.add(item.url);
          }
          syncSelection();
        };
        grid.append(tile);
        // Poster images stand in for films. Never preload a grid of video files.
        const thumb = item.video ? item.poster : item.url;
        if (!thumb) continue;
        const frame = $('.media-thumb', tile);
        const img = document.createElement('img');
        img.loading = 'lazy';
        img.alt = '';
        img.decoding = 'async';
        img.onerror = () => img.remove();
        frame.prepend(img);
        source(thumbnail(thumb)).then(url => { if (tile.isConnected) img.src = url; }).catch(() => img.remove());
      }
      moreFiles.hidden = matches.length <= limit;
      syncSelection();
    }
    function refresh() {
      items = catalog(files);
      const uploads = new Set(files.map(file => file.url));
      items.forEach(item => { item.uploaded = uploads.has(item.url); });
      render();
    }
    function reset() {
      limit = 48;
      $('.library-scroll', root).scrollTop = 0;
      render();
    }
    query.oninput = reset;
    moreFiles.onclick = () => { limit += 48; render(); };
    for (const button of $$('[data-filter]', root)) button.onclick = () => {
      filter = button.dataset.filter;
      reset();
    };
    async function receive(batch) {
      const incoming = [...batch];
      input.value = '';
      if (sending || uploading || !incoming.length) return;
      uploading++;
      sending = uploadButton.disabled = true;
      refreshPublish();
      syncSelection();
      const failed = [], added = [];
      try {
        for (const [i, file] of incoming.entries()) {
          const text = (i + 1) + ' of ' + incoming.length;
          status.textContent = text;
          if (!accepts(file, accept)) {
            failed.push(file.name + ' · Unsupported format');
            continue;
          }
          try {
            added.push(await sendFile(file, step => { status.textContent = text + ' · ' + step; }, role));
          } catch (error) { failed.push(file.name + ' · ' + error.message); }
        }
      } finally {
        sending = uploadButton.disabled = false;
        uploading--;
        refreshPublish();
      }
      if (added.length) {
        const posters = added.filter(item => item.meta?.poster).map(item =>
          ({url:item.meta.poster, name:item.name.replace(/\.mp4$/i, '-poster.') + item.meta.poster.split('.').pop()}));
        files.unshift(...added, ...posters);
        if (picking && !multiple) selected.clear();
        if (picking) for (const file of multiple ? added : added.slice(0,1)) selected.add(file.url);
        filter = kinds[0][0];
        query.value = '';
        limit = 48;
        $('.library-scroll', root).scrollTop = 0;
      }
      status.textContent = failed.length ? failed.join(' · ') : added.length === 1 ? '1 file uploaded · ' + added[0].summary : added.length + ' files uploaded';
      refresh();
    }
    uploadButton.onclick = () => input.click();
    input.onchange = () => receive(input.files);
    root.ondragover = event => {
      event.preventDefault();
      if (event.dataTransfer.types.includes('Files')) root.classList.add('over');
    };
    root.ondragleave = event => { if (!root.contains(event.relatedTarget)) root.classList.remove('over'); };
    root.ondrop = event => {
      event.preventDefault();
      root.classList.remove('over');
      receive(event.dataTransfer.files);
    };
    uploadButton.disabled = true;
    try {
      const listed = demo ? await preview.uploads() : (await post('media', {})).items;
      if (!root.isConnected) return;
      files.push(...listed);
      status.textContent = '';
    } catch (error) {
      status.textContent = 'Could not list uploads. ' + error.message;
    }
    uploadButton.disabled = false;
    if (root.isConnected) refresh();
  }

  function asset(container, data, key, label, {wide = false, motion = false, onUpdate} = {}) {
    const node = document.createElement('div');
    node.className = 'asset' + (wide ? ' wide' : '');
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', label);
    const role = key === 'animation' ? 'loop' : 'film';
    const extensions = motion ? mediaTypes : imageTypes;
    const type = extensions === imageTypes ? 'image' : extensions === videoTypes ? 'video' : 'image or video';
    node.innerHTML = '<div class="asset-label">' + esc(label) +
      (role === 'loop' ? ' · 6 s max, silent' : '') + '</div>' +
      '<input type="file" accept="' + extensions + '" aria-label="Upload ' + esc(label) + '" hidden>' +
      '<div class="asset-stage"><div class="asset-frame"></div>' +
      '<div class="asset-actions">' +
      '<button type="button" class="replace">' + icon('upload') + 'Upload new</button>' +
      '<button type="button" class="remove">' + icon('close') + 'Remove</button></div></div>' +
      '<div class="asset-tools"><button type="button" class="browse">' + icon('library') + 'Library</button>' +
      '<button type="button" class="link">Use link</button></div>' +
      '<div class="url" hidden><input aria-label="' + esc(label) + ' link" placeholder="https://…" autocomplete="off"></div>' +
      '<div class="upload" role="status" hidden></div>';
    container.append(node);
    const drop = $('.asset-frame', node), picker = $('[type=file]', node);
    const stage = $('.asset-stage', node), actions = $('.asset-actions', stage);
    const replace = $('.replace', actions), remove = $('.remove', actions);
    const address = $('.url input', node), link = $('.link', node), progress = $('.upload', node);
    const problem = () => { drop.innerHTML = '<span>Preview unavailable</span>'; };
    async function render() {
      const value = data[key];
      actions.hidden = !value && key !== 'src';
      replace.hidden = !value;
      link.textContent = value && !preview.isLocal(value) ? 'Edit link' : 'Use link';
      address.value = preview.isLocal(value) ? '' : value || '';
      address.setCustomValidity('');
      drop.replaceChildren();
      if (!value) {
        drop.innerHTML = '<button type="button" aria-label="Upload ' + type + '" title="Upload or drop ' + type + '">' + icon('upload') + 'Upload</button>';
        $('button', drop).onclick = () => picker.click();
        return;
      }
      try {
        const url = await source(value);
        if (value !== data[key]) return;
        let media;
        if (motion && (isMovie(url) || data.video === true)) {
          media = document.createElement('video');
          media.playsInline = true;
          media.preload = 'metadata';
          if (data.videoMeta?.src === value && data.videoMeta.poster) {
            media.poster = await source(data.videoMeta.poster);
            if (value !== data[key]) return;
            media.preload = 'none';
          }
          if (key === 'animation' && !matchMedia('(prefers-reduced-motion: reduce)').matches) media.muted = media.loop = media.autoplay = true;
          else media.controls = true;
          media.onloadedmetadata = () => {
            if (key === 'src' && !data.ratio && media.videoHeight && drop.contains(media)) {
              data.ratio = media.videoWidth / media.videoHeight;
              const card = node.closest('.photo');
              const thumb = card && $('#sheet [data-index="' + card.dataset.index + '"]');
              if (thumb) thumb.style.aspectRatio = data.ratio;
            }
          };
        } else {
          media = document.createElement('img');
          media.alt = label;
          media.loading = 'lazy';
        }
        media.onerror = () => { if (drop.contains(media)) problem(); };
        media.src = url;
        drop.replaceChildren(media);
      } catch { if (value === data[key]) problem(); }
    }
    function update(value) {
      if (key === 'src' && value !== data[key]) bindVideo(data, value);
      data[key] = value;
      onUpdate?.();
      dirty();
      render();
    }
    link.onclick = () => {
      if (!address.checkValidity()) { address.reportValidity(); return; }
      address.parentNode.hidden = !address.parentNode.hidden;
      if (!address.parentNode.hidden) address.select();
    };
    address.oninput = () => {
      const value = address.value.trim();
      try {
        const url = new URL(value, preview.root);
        if (value && !['https:', 'http:'].includes(url.protocol)) throw new Error();
        if (value && (/^(?:\/\/|.*\\)|(?:^|\/)\.\.(?:\/|$)/.test(value) || /^(?:www\.|player\.)?(?:vimeo\.com|youtube\.com|youtu\.be)$/i.test(url.hostname) || (!motion && isMovie(value)))) {
          return address.setCustomValidity('Use a direct image link or site path.');
        }
        address.setCustomValidity('');
      } catch { address.setCustomValidity('Use a web link or a site path.'); }
    };
    address.onchange = () => { if (address.reportValidity()) update(address.value.trim()); };
    address.onkeydown = event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (address.reportValidity()) address.blur();
      }
    };
    $('.browse', node).onclick = () => chooseMedia(label, {
      accept:extensions, role,
      use:([path]) => {
        // A film reused as a hover asset needs its own short, silent file.
        if (role === 'loop' && isMovie(path) && !mediaMeta.get(path)?.loop &&
            (preview.isLocal(path) || /^media\/uploads\/[\w-]+\.\w+$/i.test(path))) {
          return receive(null, path);
        }
        update(path);
        address.parentNode.hidden = true;
      }
    });
    replace.onclick = () => picker.click();
    remove.onclick = async () => {
      if (uploading || !await confirmAction('Remove ' + label.toLowerCase() + '?',
        'Other uses of this file stay unchanged.', 'Remove')) return;
      update('');
      address.parentNode.hidden = true;
      $('button', drop).focus();
    };
    picker.onchange = () => receive(picker.files[0]);
    stage.ondragover = event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      stage.classList.add('over');
    };
    stage.ondragleave = event => {
      if (!stage.contains(event.relatedTarget)) stage.classList.remove('over');
    };
    stage.ondrop = event => {
      event.preventDefault();
      stage.classList.remove('over');
      receive(event.dataTransfer.files[0]);
    };
    async function receive(file, existing) {
      if ((!file && !existing) || node.inert) return;
      picker.value = '';
      if (file && !accepts(file, extensions)) {
        if (extensions === videoTypes) return message('Choose an MP4, M4V, WebM or MOV video.');
        return message(motion ? 'Choose a JPG, PNG, GIF, WebP, AVIF, MP4, WebM or MOV file.' : 'Choose a JPG, PNG, GIF, WebP or AVIF image.');
      }
      uploading++;
      refreshPublish();
      node.inert = true;
      progress.hidden = false;
      progress.textContent = 'Preparing…';
      try {
        if (existing) {
          let blob;
          if (preview.isLocal(existing)) {
            blob = await preview.file(existing);
          } else {
            const response = await fetch(await source(existing), {mode:'same-origin'});
            if (response.ok) blob = await response.blob();
          }
          if (!blob) throw new Error('Could not read this film. Try uploading the original file.');
          file = new File([blob], filename(existing), {type:blob.type});
        }
        const uploaded = await sendFile(file, step => { progress.textContent = step; }, role);
        update(uploaded.url);
        message(uploaded.summary);
        address.parentNode.hidden = true;
      } catch (error) { message(error.message, 8000); }
      finally {
        node.inert = false;
        progress.hidden = true;
        uploading--;
        refreshPublish();
      }
    }
    render();
    return update;
  }

  function editor(body, submit) {
    listY = scrollY;
    window.scrollTo(0, 0);
    main.innerHTML = '<form id="edit"><div class="actions"><button type="button" class="back">' +
      icon('back') + pageName(tab) + '</button><div class="buttons">' +
      '<button type="submit" id="publish" class="button active" disabled>' + saveLabel() + '</button></div></div>' +
      body + '</form>';
    const form = $('#edit');
    form.addEventListener('input', event => { if (event.target.type !== 'file') dirty(); });
    form.onsubmit = event => {
      event.preventDefault();
      if (changed && !busy && !uploading) submit(new FormData(form));
    };
    $('.back', form).onclick = async () => { if (await mayLeave()) showList(true); };
    return form;
  }
  const field = (label, name, value, attrs = '') => '<label class="field"><span>' + esc(label) +
    '</span><input name="' + esc(name) + '" value="' + esc(value) + '" ' + attrs + '></label>';
  function uniqueId(title) {
    const base = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
    let id = base, n = 2;
    while (site.projects.some(p => p.id === id) || site.trash?.some(entry => entry.project.id === id)) id = base + '-' + n++;
    return id;
  }
  // These are the original eight columns, measured inside the 1280 px artboard.
  // Keep stored coordinates intact until the editor chooses a different layout.
  const columns = (start, span) => ({x:(60 + start * 152.5) / 1280, width:(span * 152.5 - 60) / 1280});
  const mobileFull = photo => photo.mobileLayout ? photo.mobileLayout === 'full' : (photo.width ?? 1) > .86;
  const option = (key, value, label, face, selected) =>
    '<button type="button" data-' + key + '="' + value + '" title="' + label + '" aria-label="' + label +
    '" aria-pressed="' + selected + '">' + face + '</button>';
  function devices(label, phone) {
    return '<div class="segments devices" role="group" aria-label="' + label + '">' +
      option('device','desktop','Desktop','<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="1.5" y="3" width="17" height="11" rx="1.5"/><path d="M10 14v3m-4 0h8"/></svg>Desktop',!phone) +
      option('device','mobile','Mobile','<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="5" y="1.5" width="10" height="17" rx="2"/><path d="M9 16h2"/></svg>Mobile',phone) + '</div>';
  }

  function symbolEditor(container, item) {
    const controls = document.createElement('div');
    controls.className = 'symbol-settings';
    let phone = matchMedia('(max-width: 820px)').matches;
    asset(container, item, 'symbol', 'Project symbol', {onUpdate:display});
    const symbol = container.lastElementChild;
    symbol.classList.add('symbol-art');
    container.append(controls);
    function display() {
      controls.hidden = !item.symbol;
      const desktop = item.symbolWidth ?? 200;
      const mobileSize = window.LomannPhone?.symbol(item) ?? item.mobileSymbolWidth ?? Math.max(42, Math.min(90, desktop / 5.5));
      symbol.style.setProperty('--symbol-size',(phone ? mobileSize : desktop / 5.5) + '%');
      const values = phone ? [null,32,54,76] : [183.8,245,412.5];
      const current = phone ? (item.mobileSymbolWidth ?? null) : desktop;
      controls.innerHTML = devices('Symbol preview', phone) +
        '<div class="segments" role="group" aria-label="Symbol size">' + values.map((size, i) => {
          const n = i - Number(phone);
          return option('size',size ?? 'auto',['Small','Medium','Large'][n] || 'Automatic',
            ['S','M','L'][n] || 'Auto',current === size);
        }).join('') + '</div>';
    }
    controls.onclick = e => {
      const button = e.target.closest('button');
      if (!button) return;
      const {device,size} = button.dataset;
      if (device) phone = device === 'mobile';
      else {
        if (size === 'auto') delete item.mobileSymbolWidth;
        else item[phone ? 'mobileSymbolWidth' : 'symbolWidth'] = Number(size);
        dirty();
      }
      display();
      $(device ? '[data-device="' + device + '"]' : '[data-size="' + size + '"]',controls)?.focus({preventScroll:true});
    };
    display();
  }

  const layouts = [
    [],
    [['Small',[2]],['Medium',[4]],['Large',[6]],['Inset',[8]],['Full bleed',[0]]],
    [['Compact pair',[2,2]],['Inset pair',[3,3]],['Equal pair',[4,4]],['Left wider',[5,3]],['Right wider',[3,5]]],
    [['Centred trio',[2,2,2]],['Wide centre',[2,4,2]],['Wide left',[4,2,2]],['Wide right',[2,2,4]]]
  ];
  const equalRow = count => {
    if (count === 1) return [{x:0,width:1}];
    if (count === 2) return [columns(0,4),columns(4,4)];
    if (count === 3) return [columns(1,2),columns(3,2),columns(5,2)];
    const gap = Math.min(.02, .2 / count);
    const width = (1 - gap * (count - 1)) / count;
    return Array.from({length:count}, (_,i) => ({width,x:i*(width+gap)}));
  };
  function template(spans, alignment) {
    if (!spans[0]) return [{x:0,width:1}];
    const free = 8 - spans.reduce((a,b) => a+b,0);
    let start = alignment === 'left' ? 0 : alignment === 'right' ? free : free / 2;
    return spans.map(span => { const slot = columns(start,span); start += span; return slot; });
  }
  function diagram(slots) {
    const bleed = slots.length === 1 && slots[0].width === 1;
    return '<span class="diagram' + (bleed ? ' bleed' : '') + '" aria-hidden="true">' + slots.map(slot =>
      '<i style="left:' + slot.x * 100 + '%;width:' + slot.width * 100 + '%"></i>').join('') + '</span>';
  }

  const layoutOf = photo => ({row:photo.row, width:photo.width, x:photo.x, offsetY:photo.offsetY, mobileLayout:photo.mobileLayout});
  const numbered = index => String(index + 1).padStart(2, '0');

  function galleryEditor(form, photos, setCover) {
    const list = $('#photos', form);
    const sheet = $('#sheet', form);
    const picker = $('#batch', form);
    const drop = $('#drop', form);
    const status = $('#batch-progress', form);
    const sameRow = i => i > 0 && photos[i].row != null && photos[i].row === photos[i-1].row;
    const nextRow = () => (photos.at(-1)?.row ?? photos.length) + 1;
    let active = 0;
    let phone = matchMedia('(max-width: 820px)').matches;
    const bar = $('#gallery-devices',form);
    bar.innerHTML = devices('Gallery preview',phone);
    bar.onclick = e => {
      const mode = e.target.closest('[data-device]');
      if (!mode) return;
      phone = mode.dataset.device === 'mobile';
      for (const b of $$('[data-device]',bar)) b.setAttribute('aria-pressed',b === mode);
      updatePickers();
      drawSheet();
    };

    // Custom desktop layouts belong to slots, so reordering photos keeps their reset buttons.
    const resets = [];
    function rowStart(i) {
      while (sameRow(i)) i--;
      return i;
    }
    function rowMembers(first) {
      let last=first;
      while (last+1 < photos.length && sameRow(last+1)) last++;
      return photos.slice(first,last+1);
    }
    const closeTo = (a,b) => Math.abs(a-b)<.00001;
    function updatePickers() {
      bar.hidden = !photos.length;
      sheet.classList.toggle('phone',phone);
      photos.forEach((photo,i) => {
        const settings = $('.photo-settings',list.children[i]);
        const picker = $('.layout-picker',settings);
        const first = rowStart(i);
        const row = rowMembers(first);
        const single = row.length === 1;
        const paired = $('[name=paired]',settings);
        paired.parentNode.hidden = !i || phone;
        const x = photo.x ?? 0, width = photo.width ?? 1;
        const align = closeTo(x,(1-width)/2) ? 'center' : closeTo(x,60/1280) ? 'left' :
          closeTo(x+width,1220/1280) ? 'right' : null;
        const presets = layouts[row.length] || [['Equal widths',[]]];
        const slotsFor = spans => spans.length ? template(spans,single ? align : 'center') : equalRow(row.length);
        let matchesPreset = false;
        if (phone) {
          picker.innerHTML = '<div class="segments" role="group" aria-label="Mobile margins">' +
            [['auto','Auto'],['inset','Inset'],['full','Full']].map(([v,label]) =>
              option('margin',v,label,label,(photo.mobileLayout || 'auto') === v)).join('') + '</div>';
        } else {
          picker.innerHTML = '<div class="segments templates" role="group" aria-label="' +
            (single ? 'Image size' : 'Row layout') + '">' +
            presets.map(([title,spans],k) => {
              const slots=slotsFor(spans);
              const selected=slots.every((slot,n)=>closeTo(slot.width,row[n].width ?? 1) &&
                closeTo(slot.x,row[n].x ?? 0) && !row[n].offsetY);
              if (selected) matchesPreset = true;
              return option('layout',k,title,diagram(slots),selected);
            }).join('') + '</div>' +
            (single ? '<div class="segments" role="group" aria-label="Alignment">' +
              [['left','Left'],['center','Centre'],['right','Right']].map(([pos,label]) =>
                option('position',pos,label,label,align===pos && width<1160/1280)).join('') + '</div>' : '') +
            (resets[first] ? '<button type="button" class="reset-layout">Reset layout</button>' : '');
        }
        picker.onclick = e => {
          const b=e.target.closest('button');
          if (!b || uploading || busy) return;
          const {position,layout,margin}=b.dataset;
          const reset = b.classList.contains('reset-layout');
          if (!margin && !matchesPreset && !resets[first]) {
            resets[first] = row.map(({width,x,offsetY}) => ({width,x,offsetY}));
          }
          if (reset) {
            row.forEach((p,j) => Object.assign(p,resets[first][j]));
            delete resets[first];
          } else if (margin) {
            if (margin==='auto') delete photo.mobileLayout;
            else photo.mobileLayout=margin;
          } else if (position) {
            // Reposition within the print margins. Start with a useful size for a full-width image.
            let width=photo.width ?? 1;
            if (width >= 1160/1280) width=columns(0,position==='center'?6:4).width;
            photo.width=width;
            photo.x=position==='left'?60/1280:position==='right'?1220/1280-width:(1-width)/2;
          } else {
            const slots = slotsFor(presets[Number(layout)][1]);
            row.forEach((p,j)=>Object.assign(p,slots[j],{offsetY:0}));
          }
          updatePickers();
          drawSheet();
          select(i);
          const focus = reset ? $('.photo-handle',list.children[i]) :
            $('[data-' + (position ? 'position' : margin ? 'margin' : 'layout') + '="' +
              (position || margin || layout) + '"]',picker);
          focus?.focus({preventScroll:true});
          dirty();
        };
      });
    }

    function select(index) {
      active = index;
      for (const card of list.children) card.classList.toggle('selected', Number(card.dataset.index) === index);
      for (const thumb of sheet.querySelectorAll('button')) thumb.classList.toggle('selected', Number(thumb.dataset.index) === index);
      const focus = sheet.querySelector('.selected');
      if (focus && getComputedStyle(sheet).position === 'sticky') {
        const box = focus.getBoundingClientRect(), view = sheet.getBoundingClientRect();
        if (box.bottom < view.top || box.top > view.bottom) sheet.scrollTop += box.top - view.top - 12;
      }
    }
    function drawSheet() {
      sheet.replaceChildren();
      const count = photos.length;
      $('#gallery-count').textContent = count;
      sheet.hidden = !count;
      let row;
      const slots = phone && window.LomannPhone ? window.LomannPhone.layout(photos) :
        photos.map((photo, index) => ({ index, size:mobileFull(photo)?'f':'', gap:25 }));
      slots.forEach(({index:i, size, gap}, position) => {
        const photo = photos[i];
        if (phone ? size !== 'right' : !sameRow(i)) {
          row = document.createElement('div');
          row.className = 'sheet-row';
          if (phone && position) row.style.marginTop = (gap / 390 * 100) + '%';
          sheet.append(row);
        }
        const thumb = document.createElement('button');
        const half = size === 'left' || size === 'right' || size === 'c';
        const w = phone ? (half ? 157.5/390 : size === 'f' ? 1 : 340/390) : photo.width ?? 1;
        const x = phone ? (size === 'right' ? 207.5 : size === 'c' ? 116.25 : size === 'f' ? 0 : 25) / 390 : photo.x ?? 0;
        thumb.type = 'button';
        thumb.dataset.index = i;
        thumb.setAttribute('aria-label', 'Edit gallery item ' + (i + 1) + (photo.alt ? ' · ' + photo.alt : ''));
        thumb.style.gridArea = '1 / 1';
        thumb.style.width = (100 * w) + '%';
        thumb.style.marginLeft = (100 * x) + '%';
        thumb.style.marginTop = (phone ? 0 : 100 * (photo.offsetY || 0)) + '%';
        thumb.style.aspectRatio = photo.ratio || 1.5;
        thumb.classList.toggle('selected', active === i);
        const film = photo.video || isMovie(photo.src);
        const still = film ? (photo.videoMeta?.src === photo.src && photo.videoMeta.poster) : photo.src;
        if (film) {
          thumb.classList.add('film');
          thumb.textContent = '▷';
        }
        if (still) {
          const img = document.createElement('img');
          img.alt = '';
          img.decoding = 'async';
          img.loading = 'lazy';
          img.onerror = () => img.remove();
          img.onload = () => {
            if (thumb.isConnected && !photo.ratio && img.naturalHeight) {
              photo.ratio = img.naturalWidth / img.naturalHeight;
              thumb.style.aspectRatio = photo.ratio;
            }
          };
          source(still).then(url => { if (thumb.isConnected) img.src = url; }).catch(() => img.remove());
          thumb.append(img);
        }
        thumb.onclick = () => {
          select(i);
          list.children[i].scrollIntoView({block:'center'});
          $('.photo-handle', list.children[i]).focus({preventScroll:true});
        };
        row.append(thumb);
      });
    }

    // Moving photographs keeps the layout slots in place, including imported
    // offsets and widths. The caption, ratio and metadata travel with each file.
    function move(index, to) {
      if (uploading || to < 0 || to >= photos.length || index === to) return;
      const slots = photos.map(layoutOf);
      photos.splice(to, 0, photos.splice(index, 1)[0]);
      photos.forEach((photo, i) => Object.assign(photo, slots[i]));
      render(to);
      $('.photo-handle', list.children[to]).focus();
      dirty();
    }

    function setJoined(index, joined) {
      // Reflow only the rows touched by a join or split.
      delete resets[rowStart(index)];
      delete resets[rowStart(index - 1)];
      const groups = [];
      photos.forEach((photo, i) => {
        if (!(i === index ? joined : sameRow(i))) groups.push([]);
        groups.at(-1).push(photo);
      });
      const affected = [photos[index], photos[index - 1]];
      groups.forEach((group, n) => {
        const resize = group.some(photo => affected.includes(photo));
        const slots = equalRow(group.length);
        group.forEach((photo, i) => {
          photo.row = n + 1;
          if (resize) Object.assign(photo,slots[i],{offsetY:0});
        });
      });
      render(index);
      $('input[name=paired]', list.children[index]).focus({preventScroll:true});
      dirty();
    }

    function render(index = active) {
      active = Math.max(0, Math.min(index, photos.length - 1));
      list.replaceChildren();
      photos.forEach((photo, i) => {
        const card = document.createElement('div');
        card.className = 'photo' + (active === i ? ' selected' : '');
        card.dataset.index = i;
        card.innerHTML =
          '<div class="photo-bar"><button type="button" class="photo-handle handle" aria-label="Reorder photo ' + (i + 1) +
          '" title="Drag to reorder, or press ↑ or ↓">' + icon('handle') + numbered(i) + '</button>' +
          '<button type="button" class="earlier" aria-label="Move photo up"' + (!i ? ' disabled' : '') + '>↑</button>' +
          '<button type="button" class="later" aria-label="Move photo down"' + (i === photos.length - 1 ? ' disabled' : '') + '>↓</button>' +
          '</div>' +
          '<div class="photo-body"><div class="photo-media"></div><div class="photo-settings">' +
          '<div class="layout-picker"></div>' +
          '<label class="check"><input type="checkbox" name="paired"' +
          (sameRow(i) ? ' checked' : '') + '>Join previous row</label>' +
          '<details class="alt-option"><summary>Alt text</summary>' +
          field('Alternative text','alt',photo.alt,'placeholder="Describe the image"') +
          '</details></div></div>';
        list.append(card);
        const useCover = document.createElement('button');
        useCover.hidden = !!photo.video || isMovie(photo.src);
        asset($('.photo-media', card), photo, 'src', 'Image or video', {motion:true, onUpdate: () => {
          photo.video = isMovie(photo.src);
          useCover.hidden = photo.video;
          drawSheet();
        }});
        useCover.type = 'button';
        useCover.textContent = 'Use as cover';
        useCover.className = 'use-cover';
        useCover.onclick = () => {
          if (uploading) return;
          if (!photo.src) return message('Add a photo first.');
          setCover(photo.src);
          message('Cover changed. Save to keep the new cover.');
        };
        $('.asset-tools', card).append(useCover);
        card.onfocusin = () => select(i);
        const handle = $('.photo-handle', card);
        handle.onpointerdown = e => drag(e, card, i, '#photos .photo', move);
        handle.onkeydown = e => {
          if (!['ArrowUp','ArrowDown'].includes(e.key)) return;
          e.preventDefault();
          move(i, i + (e.key === 'ArrowUp' ? -1 : 1));
        };
        $('.earlier', card).onclick = () => move(i, i - 1);
        $('.later', card).onclick = () => move(i, i + 1);
        const removePhoto = $('.asset-actions .remove', card);
        removePhoto.classList.add('remove-section');
        removePhoto.onclick = async () => {
          if (uploading || (photo.src && !await confirmAction('Remove item ' + (i + 1) + '?', 'This removes it from the gallery when you save.', 'Remove'))) return;
          const row = photo.row;
          delete resets[rowStart(i)];
          resets.splice(i, 1);
          photos.splice(i, 1);
          const rest = row != null ? photos.filter(p => p.row === row) : [];
          if (rest.length === 1) Object.assign(rest[0], {width:1, x:0, offsetY:0});
          render(i);
          dirty();
        };
        const alt = $('[name=alt]', card);
        alt.oninput = () => {
          photo.alt = alt.value;
          const thumb = $('[data-index="' + i + '"]',sheet);
          if (thumb) thumb.setAttribute('aria-label','Edit gallery item ' + (i+1) + (photo.alt ? ' · ' + photo.alt : ''));
        };
        $('[name=paired]', card).onchange = e => {
          if (uploading) e.target.checked = sameRow(i);
          else setJoined(i, e.target.checked);
        };
      });
      updatePickers();
      drawSheet();
    }

    async function addFiles(files) {
      if (busy || uploading || !files.length) return;
      const incoming = Array.from(files);
      picker.value = '';
      if (incoming.some(f => !accepts(f, mediaTypes))) {
        return message('Choose JPG, PNG, GIF, WebP, AVIF, MP4, WebM or MOV files.');
      }
      uploading++;
      refreshPublish();
      drop.inert = list.inert = true;
      status.hidden = false;
      const first = photos.length;
      const failed = [];
      for (const [i, file] of incoming.entries()) {
        const caption = (i + 1) + ' of ' + incoming.length;
        status.textContent = caption;
        try {
          const {url:src} = await sendFile(file, step => { status.textContent = caption + ' · ' + step; });
          const photo = {src, alt:'', width:1, x:0, row:nextRow()};
          if (isMovie(src)) { photo.video = true; bindVideo(photo, src); }
          else if (typeof createImageBitmap === 'function') {
            const bitmap = await createImageBitmap(file).catch(() => null);
            if (bitmap) { photo.ratio = bitmap.width / bitmap.height; bitmap.close(); }
          }
          photos.push(photo);
          dirty();
        } catch (error) { failed.push(file.name + ' · ' + error.message); }
      }
      uploading--;
      refreshPublish();
      drop.inert = list.inert = false;
      status.hidden = true;
      if (photos.length > first) render(first);
      if (failed.length) message(failed.join(' · '), 8500);
    }
    picker.onchange = () => addFiles(picker.files);
    drop.onclick = () => picker.click();
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => {
      e.preventDefault();
      drop.classList.remove('over');
      addFiles(e.dataTransfer.files);
    };
    $('#gallery-library').onclick = () => chooseMedia('gallery', {
      multiple:true,
      use:paths => {
        const first = photos.length;
        for (const src of paths) {
          const photo = {src, alt:'', width:1, x:0, row:nextRow()};
          if (isMovie(src)) { photo.video = true; bindVideo(photo, src); }
          photos.push(photo);
        }
        dirty();
        render(first);
        list.children[first].scrollIntoView({block:'center'});
      }
    });
    $('#add-link').onclick = () => {
      if (uploading) return;
      photos.push({src:'', alt:'', width:1, x:0, row:nextRow()});
      render(photos.length - 1);
      const card = list.lastElementChild;
      $('.link', card).click();
      card.scrollIntoView({block:'center'});
      dirty();
    };
    render();
    return () => {
      const index = photos.findIndex(photo => !photo.src);
      if (index < 0) return true;
      message('Choose a file or link for photo ' + (index + 1) + ', or remove it.');
      list.children[index].scrollIntoView({block:'center'});
      return false;
    };
  }

  function editProject(index) {
    const fresh = index === -1;
    const item = fresh ? {
      title:'', image:'', animation:'', hero:'', symbol:'', symbolWidth:183.8, heading:'', description:'', gallery:[], tags:[],
      credits:[{label:'Kunde',value:''}], year:String(new Date().getFullYear()), inGrid:true
    } : clone(site.projects[index]);
    item.gallery ??= [];
    const count = site.projects.length + Number(fresh);
    document.title = (fresh ? 'New project' : item.title) + ' · Atelier Lomann';
    const form = editor(
      '<input name="title" class="title" aria-label="Project title" placeholder="Project title" required pattern=".*\\S.*" value="' + esc(item.title) + '">' +
      '<div class="form-grid"><div>' +
      '<p class="caption" id="categories">Categories</p><div class="choices" role="group" aria-labelledby="categories">' +
      site.tags.map(tag => '<label><input type="checkbox" name="tag" value="' + esc(tag) + '"' + (item.tags.includes(tag) ? ' checked' : '') +
        '><span>' + swatch(tag) + esc(tag) + '</span></label>').join('') + '</div>' +
      '<div class="two">' + field('Year', 'year', item.year, 'inputmode="numeric"') +
      field('Position', 'position', fresh ? 1 : index + 1, 'type="number" min="1" max="' + count + '" required') + '</div>' +
      '<div class="block"><p class="caption">Credits</p><div id="credits"></div>' +
      '<button type="button" class="text-add" id="add-credit">' + icon('plus') + 'Add credit</button></div>' +
      '<label class="check"><input type="checkbox" name="inGrid"' + (item.inGrid !== false ? ' checked' : '') + '>Show in portfolio</label></div>' +
      '<div><div class="asset-grid" id="media"></div>' +
      '<details id="hover-option" class="alt-option"><summary>Hover image or loop</summary></details></div></div>' +
      '<div class="form-grid story"><div><label class="field"><span>Heading</span><textarea name="heading" rows="2">' + esc(item.heading) + '</textarea></label>' +
      field('Website', 'external', item.external, 'type="url" pattern="https?://.+" placeholder="https://…"') + '</div>' +
      '<label class="field"><span>Description</span><textarea name="description" rows="5">' + esc(item.description) + '</textarea></label></div>' +
      '<section id="gallery"><div class="gallery-heading"><h2>Gallery<span class="count" id="gallery-count"></span></h2>' +
      '<div class="gallery-tools"><button type="button" class="text-add" id="gallery-library">' + icon('library') + 'Library</button>' +
      '<button type="button" class="text-add" id="add-link">' + icon('plus') + 'Add by link</button></div></div>' +
      '<input type="file" multiple id="batch" accept="' + mediaTypes + '" hidden>' +
      '<button type="button" id="drop">' + icon('upload') + 'Upload or drop files</button>' +
      '<p class="hint" id="batch-progress" role="status" hidden></p>' +
      '<div id="gallery-devices"></div>' +
      '<div class="gallery-grid"><div id="photos"></div><aside id="sheet" aria-label="Gallery layout"></aside></div></section>' +
      (fresh ? '' : '<button type="button" class="danger" id="delete">Move to Trash</button>'),
      fields => {
        if (!validGallery()) return;
        const title = fields.get('title').trim();
        const tags = fields.getAll('tag');
        const credits = $$('.credit', form).map(row => ({
          ...item.credits[Number(row.dataset.original)],
          label:$('.role', row).value.trim(), value:$('.value', row).value.trim()
        })).filter(c => c.value);
        if (credits.some(c => !c.label)) return message('Enter a role for each credit.');
        const next = {...item, title, id:item.id || uniqueId(title), year:fields.get('year').trim(),
          tags:[...item.tags.filter(tag => tags.includes(tag)), ...tags.filter(tag => !item.tags.includes(tag))],
          heading:fields.get('heading').trim(), description:fields.get('description').trim(), external:fields.get('external').trim(),
          credits, inGrid:fields.has('inGrid')};
        const generated = [
          ['Type', next.tags.map(tag => '• ' + tag.toUpperCase()).join(' '), item.tags.join() !== next.tags.join()],
          ['Jahr', next.year, item.year !== next.year]
        ];
        for (const [label,value,modified] of generated) {
          const original = item.credits.find(c => c.label === label);
          if (value && (fresh || original || modified)) {
            const index = original ? item.credits.indexOf(original) : credits.length;
            credits.splice(index, 0, {...original, label, value:original && !modified ? original.value : value});
          }
        }
        const projects = [...site.projects];
        if (!fresh) projects.splice(index, 1);
        projects.splice(Number(fields.get('position')) - 1, 0, next);
        search = '';
        if (fresh) listY = 0;
        save({...site, projects}, 'Project published');
      });
    const container = $('#media');
    const setCover = asset(container, item, 'image', 'Cover', {onUpdate: () => {
      if (item.coverSet?.original !== item.image) delete item.coverSet;
    }});
    asset(container, item, 'hero', 'Opening image');
    symbolEditor(container,item);
    const optional = $('#hover-option',form);
    optional.open = !!item.animation;
    asset(optional,item,'animation','Hover image or loop',{motion:true});
    const validGallery = galleryEditor(form, item.gallery, setCover);
    function addCredit(credit, original = -1) {
      const row = document.createElement('div');
      row.className = 'credit';
      row.dataset.original = original;
      row.innerHTML = '<input class="role" aria-label="Credit role" placeholder="Role" value="' + esc(credit.label) + '">' +
        '<input class="value" aria-label="Credit name" placeholder="Name" value="' + esc(credit.value) + '">' +
        '<button type="button" aria-label="Remove credit">' + icon('close') + '</button>';
      $('button', row).onclick = () => { row.remove(); dirty(); };
      $('#credits').append(row);
      if (original < 0) { dirty(); $('input', row).focus(); }
    }
    item.credits.forEach((credit, i) => {
      if (!['Type', 'Jahr'].includes(credit.label)) addCredit(credit, i);
    });
    $('#add-credit').onclick = () => addCredit({label:'',value:''});
    if (fresh) $('.title').focus();
    else {
      $('#preview').href = '../?project=' + encodeURIComponent(item.id);
      $('#delete').onclick = () => moveProjects(new Set([site.projects[index].id]), false);
    }
  }

  function editPage(key) {
    const sections = clone(site.pages[key]);
    document.title = pageName(key) + ' · Atelier Lomann';
    $('#preview').href = key === 'home' ? '../' : '../?page=' + encodeURIComponent(key);
    const form = editor('<h1 class="form-heading">' + esc(pageName(key)) + '</h1><section id="sections"></section>' +
      '<div class="add-sections"><button type="button" class="text-add" id="add-section">' + icon('plus') +
      (key === 'home' ? 'Add slide' : key === 'services' ? 'Add service' : 'Add section') + '</button>' +
      (key === 'about' ? '<button type="button" class="text-add" id="add-member">' + icon('plus') + 'Add team member</button>' : '') + '</div>',
      () => save({...site, pages:{...site.pages, [key]:sections}}, 'Page published'));
    const blocks = $('#sections');
    function render() {
      blocks.replaceChildren();
      sections.forEach((section, i) => {
        const block = document.createElement('div');
        block.className = 'form-grid page-section';
        const body = document.createElement('div'), media = document.createElement('div');
        media.className = 'asset-grid';
        block.append(body, media);
        blocks.append(block);
        body.innerHTML = '<div class="photo-bar"><span>' + numbered(i) + ' ' + esc(section.type) + '</span>' +
          '<button type="button" class="earlier" aria-label="Move section up"' + (!i ? ' disabled' : '') + '>↑</button>' +
          '<button type="button" class="later" aria-label="Move section down"' + (i === sections.length-1 ? ' disabled' : '') + '>↓</button>' +
          '<button type="button" class="remove-section">Remove section</button></div>' +
          field('Heading', 'heading', section.title) + '<label class="field"><span>Text</span>' +
          '<textarea rows="6">' + esc(section.text) + '</textarea></label>';
        const heading = $('input[name=heading]', body);
        const text = $('textarea', body);
        heading.oninput = e => { section.title = e.target.value; };
        text.oninput = e => { section.text = e.target.value; };
        if (key === 'home') {
          heading.closest('label').remove();
          text.closest('label').remove();
          block.classList.add('home-slide');
          asset(media, section, 'image', 'Desktop image');
          asset(media, section, 'mobileImage', 'Phone image');
        } else {
          if (section.type === 'member') {
            heading.previousElementSibling.textContent = 'Name';
            const contact = (section.text || '').split('\n');
            text.closest('label').remove();
            body.insertAdjacentHTML('beforeend',
              field('Email', 'email', contact[0]?.replace(/^\(E\)\s*/, ''), 'type="email"') +
              field('Phone', 'phone', contact[1]?.replace(/^\(T\)\s*/, ''), 'type="tel"'));
            const email = $('[name=email]', body), phone = $('[name=phone]', body);
            email.oninput = phone.oninput = () => {
              section.text = ['(E) ' + email.value.trim(), '(T) ' + phone.value.trim(), ...contact.slice(2)].join('\n');
            };
          }
          if (section.type === 'team') {
            text.closest('label').remove();
            media.remove();
          } else if (section.type === 'text' && !section.image) {
            heading.closest('label').remove();
            media.remove();
          } else {
            asset(media, section, 'image', section.type === 'member' ? 'Portrait' : 'Image', {wide:true});
          }
          if (key === 'services') {
            body.insertAdjacentHTML('beforeend', '<label class="field"><span>Projects category</span><select name="category">' +
              site.tags.map(tag => '<option' + (section.tag === tag ? ' selected' : '') + '>' + esc(tag) + '</option>').join('') +
              '</select></label><label class="field"><span>Projects link text</span><textarea rows="2" name="linkText">' +
              esc(section.linkText) + '</textarea></label>');
            $('select', body).onchange = e => { section.tag = e.target.value; };
            $('[name=linkText]', body).oninput = e => { section.linkText = e.target.value; };
          }
        }
        $('.remove-section', body).onclick = async () => {
          if (uploading || !await confirmAction('Remove section?', 'This change takes effect when you save.', 'Remove')) return;
          sections.splice(i, 1);
          dirty();
          render();
        };
        const move = to => {
          if (uploading || to < 0 || to >= sections.length) return;
          sections.splice(to, 0, sections.splice(i, 1)[0]);
          dirty();
          render();
          $('input:not([hidden]),textarea,.photo-bar button:enabled', blocks.children[to]).focus();
        };
        $('.earlier', body).onclick = () => move(i - 1);
        $('.later', body).onclick = () => move(i + 1);
      });
    }
    render();
    function appendSection(section) {
      if (uploading) return;
      sections.push(section);
      render();
      dirty();
      const block = blocks.lastElementChild;
      ($('input[name=heading],textarea,.asset-frame button', block) || $('.remove-section', block)).focus();
    }
    $('#add-section', form).onclick = () => {
      if (key === 'home') appendSection({type:'slide', image:'', mobileImage:''});
      else if (key === 'services') appendSection({type:'service', title:'', text:'', image:'', tag:site.tags[0], linkText:''});
      else appendSection({type:'text',text:''});
    };
    if (key === 'about') $('#add-member', form).onclick = () => appendSection({type:'member', title:'', text:'', image:''});
  }

  // A demo upload has no remote URL. Include its bytes beside the portable
  // site.json so a browser-only export never contains broken IndexedDB links.
  async function exportContent() {
    const files = new Map();
    const {trash, ...active} = site;
    const raw = JSON.stringify(active, (_, value) => {
      if (!preview.isLocal(value)) return value;
      const path = 'media/uploads/' + value.slice(4).split('/')[0] + '.' + value.split('.').pop().toLowerCase();
      files.set(value, path);
      return path;
    }, 2);
    const json = new Blob([raw + '\n'], {type:'application/json'});
    if (!files.size) return download(json, 'site.json');
    message('Preparing export…', 0);
    const entries = [['content/site.json', json]];
    for (const [id, path] of files) {
      const file = await preview.file(id);
      if (!file) throw new Error('A local file is missing. Replace it before exporting.');
      entries.push([path, file]);
    }
    download(await zip(entries), 'atelier-lomann-content.zip');
    message('Export ready');
  }
  async function zip(entries) {
    // ZIP32, store only. Read in chunks so films never need to fit in memory.
    const table = Uint32Array.from({length:256}, (_, c) => {
      for (let i = 0; i < 8; i++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      return c;
    });
    const u16 = n => Uint8Array.of(n, n >>> 8);
    const u32 = n => Uint8Array.of(n, n >>> 8, n >>> 16, n >>> 24);
    let offset = 0;
    const output = [], directory = [];
    for (const [name, file] of entries) {
      if (file.size + offset > 0xffffffff - 1048576) throw new Error('This export exceeds the 4 GB ZIP limit.');
      let crc = -1;
      const reader = file.stream().getReader();
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        for (const byte of value) crc = (crc >>> 8) ^ table[(byte ^ crc) & 255];
      }
      const path = new TextEncoder().encode(name);
      const info = [u16(20), u16(2048), u16(0), u16(0), u16(33), u32(~crc), u32(file.size),
        u32(file.size), u16(path.length), u16(0)];
      output.push(u32(0x04034b50), ...info, path, file);
      directory.push(u32(0x02014b50), u16(20), ...info, u16(0), u16(0), u16(0), u32(0), u32(offset), path);
      offset += 30 + path.length + file.size;
    }
    const center = new Blob(directory);
    return new Blob([...output, center, u32(0x06054b50), u32(0), u16(entries.length), u16(entries.length),
      u32(center.size), u32(offset), u16(0)], {type:'application/zip'});
  }
  function download(file, name) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
  // Let the browser stream the attachment to disk without buffering full films in JS.
  function downloadArchive(token) {
    const form = document.createElement('form');
    form.method = 'post';
    form.action = 'api.php?action=download';
    form.hidden = true;
    for (const [name, value] of Object.entries({token, csrf:session.csrf})) {
      const field = document.createElement('input');
      field.type = 'hidden';
      field.name = name;
      field.value = value;
      form.append(field);
    }
    document.body.append(form);
    try { form.submit(); } finally { form.remove(); }
  }
  $('#backup').onclick = async () => {
    if (!site || busy || uploading || changed) return message('Finish saving before downloading a backup.');
    const button = $('#backup');
    busy = button.disabled = main.inert = true;
    button.setAttribute('aria-busy', 'true');
    message('Preparing backup…', 0);
    try {
      if (demo) {
        if (preview.read() !== lastDraft) throw new Error('Preview changed in another tab. Reload before downloading.');
        const file = await window.previewBackup(site, preview, zip, text => message(text, 0));
        download(file, 'atelier-lomann-preview-' + new Date().toISOString().slice(0, 10) + '.zip');
        message('Preview backup ready. External videos stay linked.', 6500);
      } else {
        const result = await post('backup', {version:session.version});
        if (!result.token || !result.bytes) throw new Error('No backup was received.');
        downloadArchive(result.token);
        message('Backup ready · ' + Math.ceil(result.bytes / 1048576) + ' MB');
      }
    } catch (error) {
      message(error.status === 409 ? 'Content changed. Reload before downloading a backup.' : error.message, 8500);
    } finally {
      busy = button.disabled = main.inert = false;
      button.removeAttribute('aria-busy');
    }
  };
  $('#export').onclick = async () => {
    if (changed || busy || uploading) return message('Save your changes before exporting.');
    try { await exportContent(); }
    catch (error) { message(error.message, 8000); }
  };
  boot();
})();
