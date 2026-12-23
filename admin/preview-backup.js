// Export the saved preview and its media without contacting external video hosts.
window.previewBackup = async function (site, preview, zip, progress = () => {}) {
  const entries = [], paths = new Set(), uploads = new Map();
  const encoder = new TextEncoder();
  let bytes = 22; // ZIP32 end record.
  function add(path, file) {
    const length = encoder.encode(path).length;
    bytes += file.size + 76 + 2 * length;
    if (length >= 65535 || entries.length >= 65534 || bytes >= 0xffffffff) {
      throw new Error('This backup exceeds the ZIP limit of 4 GB or 65,534 files.');
    }
    if (paths.has(path)) throw new Error('Duplicate backup path: ' + path);
    paths.add(path);
    entries.push([path, file]);
  }
  function portable(value) {
    if (typeof value !== 'string' || !value.startsWith('idb:')) return value;
    const match = /^idb:([a-z0-9_-]+)\/[^/\\]*\.(jpe?g|png|gif|webp|avif|mp4|m4v|mov|webm)$/i.exec(value);
    if (!match) throw new Error('A browser upload has an invalid file reference.');
    const path = 'media/uploads/' + match[1] + '.' + match[2].toLowerCase();
    uploads.set(value, path);
    return path;
  }
  const json = data => new Blob([JSON.stringify(data, (_, value) => portable(value), 2), '\n'], {type:'application/json'});

  // Snapshot the editor before the first network request. Keep deleted projects private.
  const {trash = [], _trashRevision, ...live} = site;
  if (!Array.isArray(trash)) throw new Error('The saved trash is unreadable.');
  if (trash.length) {
    live._trashRevision = typeof _trashRevision === 'string' && /^[0-9a-f]{32}$/.test(_trashRevision)
      ? _trashRevision : crypto.randomUUID().replaceAll('-', '');
  }
  add('content/live.json', json(live));
  const deleted = json(trash);
  add('private/trash.json', deleted);
  if (live._trashRevision) add('private/trash/' + live._trashRevision + '.json', deleted);

  progress('Checking backup files…');
  const local = {mode:'same-origin', redirect:'error', cache:'no-cache'};
  const manifestError = 'The preview file list is missing or invalid. Rebuild the preview and try again.';
  const response = await fetch('backup-files.json', local);
  const assets = response.ok ? await response.json().catch(() => null) : null;
  if (!Array.isArray(assets) || !assets.length || assets.some(path =>
    typeof path !== 'string' || !path.startsWith('assets/') || /[\\%?#:\x00-\x1f]/.test(path) ||
    path.split('/').some(part => !part || part === '.' || part === '..'))) {
    throw new Error(manifestError);
  }

  // Also retain unused uploads and the original display names for the PHP library.
  for (const {url, meta} of await preview.uploads()) {
    const path = portable(url);
    if (meta) add('private/media-names/' + path.split('/').pop() + '.json', json(meta));
  }
  for (const [id, path] of uploads) {
    const file = await preview.file(id);
    if (!file?.size) throw new Error('A saved upload is missing from this browser. Restore or replace it before backing up.');
    add(path, file);
    const name = file.name || decodeURIComponent(id.split('/').pop());
    add('private/media-names/' + path.split('/').pop() + '.txt', new Blob([name]));
  }

  // Only a few fetches at a time. The ZIP writer reads the resulting blobs in chunks.
  for (let i = 0; i < assets.length; i += 4) {
    const batch = assets.slice(i, i + 4);
    const files = await Promise.all(batch.map(async path => {
      const result = await fetch('../' + path, local);
      if (!result.ok) throw new Error('Could not back up ' + path);
      const file = await result.blob();
      if (!file.size || file.type.startsWith('text/html')) throw new Error('Missing preview file: ' + path);
      return file;
    }));
    batch.forEach((path, index) => add(path, files[index]));
    progress('Backing up assets ' + (i + batch.length) + ' / ' + assets.length);
  }

  add('RESTORE.txt', new Blob([
    'Preview content and media backup\n\n',
    'Some preview media is remotely hosted. External footage stays linked. Archive it separately before retiring its host.\n',
    'Keep this ZIP private. It includes deleted projects and unused browser uploads.\n\n',
    'Restore on a protected copy of the matching PHP release. Back up its current data first.\n',
    'Copy assets/ and media/uploads/ into the site folder, preserving their paths.\n',
    'Copy the contents of private/ into the configured privateDir outside every public web root.\n',
    'Restore content/live.json last. Verify the published projects, trash, media library and linked footage before switching sites.\n',
    'The application code, passwords, host settings and WordPress installation require separate backups.\n'
  ]));
  progress('Creating backup ZIP…');
  return zip(entries);
};
