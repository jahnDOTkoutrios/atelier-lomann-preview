// Shared by the editor and public preview. Keys are scoped to this installation,
// including when several previews are hosted on the same GitHub Pages domain.
(() => {
  'use strict';
  const root = new URL('../', document.currentScript.src);
  const key = 'atelier-lomann-demo-v1:' + root.pathname;
  const urls = new Map();
  let opening;

  function database() {
    if (!opening) {
      opening = new Promise((resolve, reject) => {
        const request = indexedDB.open('atelier-lomann-media-v1:' + root.pathname, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('files');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }
    return opening;
  }

  async function transact(mode, callback) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('files', mode);
      const request = callback(tx.objectStore('files'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || new Error('Browser storage unavailable.'));
    });
  }

  const isLocal = value => typeof value === 'string' && value.startsWith('idb:');
  const file = id => transact('readonly', store => store.get(id));
  // Keep the original file keys intact. List only keys and small metadata
  // records so browsing the library never reads the film data.
  async function uploads() {
    const items = [];
    await transact('readonly', store => {
      const request = store.getAllKeys();
      request.onsuccess = () => {
        const keys = new Set(request.result);
        for (const url of keys) {
          if (!isLocal(url)) continue;
          const item = {url};
          items.push(item);
          if (keys.has('meta:' + url)) {
            const read = store.get('meta:' + url);
            read.onsuccess = () => { item.meta = read.result; };
          }
        }
      };
      return request;
    });
    return items;
  }
  async function upload(media, meta) {
    const id = 'idb:' + crypto.randomUUID() + '/' + encodeURIComponent(media.name);
    await transact('readwrite', store => {
      if (meta && /\.(mp4|m4v|mov|webm)$/i.test(media.name)) store.put(meta, 'meta:' + id);
      return store.put(media, id);
    });
    return id;
  }

  async function resolve(id) {
    if (!isLocal(id)) return id;
    if (!urls.has(id)) {
      const media = await file(id);
      if (!media) throw new Error('This file is missing from this browser.');
      urls.set(id, URL.createObjectURL(media) + '#' + id.split('/').pop());
    }
    return urls.get(id);
  }

  function read() {
    try { return localStorage.getItem(key); }
    catch { return null; }
  }

  async function load() {
    const raw = read();
    if (!raw) return null;
    try {
      // The public preview only needs active projects, even when a trashed file is missing.
      const content = JSON.parse(raw);
      delete content.trash;
      const active = JSON.stringify(content);
      const ids = new Set();
      JSON.parse(active, (_, value) => {
        if (isLocal(value)) ids.add(value);
        return value;
      });
      await Promise.all([...ids].map(resolve));
      return JSON.parse(active, (_, value) => urls.get(value) || value);
    } catch (error) {
      console.warn('The local preview could not be loaded.', error);
      return null;
    }
  }

  async function reset() {
    localStorage.removeItem(key);
    for (const url of urls.values()) URL.revokeObjectURL(url.split('#')[0]);
    urls.clear();
    if (window.indexedDB) await transact('readwrite', store => store.clear());
  }

  window.AtelierPreview = {
    root, load, read, upload, uploads, resolve, reset, isLocal, file,
    save(site) { localStorage.setItem(key, JSON.stringify(site)); }
  };
})();
