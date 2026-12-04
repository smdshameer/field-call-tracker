/**
 * Photos on tickets are either inline data URLs (just picked) or "photo:<hash>" references to the server.
 * Any <img src> or <a href> holding a reference is filled in here, after login, so the screens need no changes.
 * shrink() makes a picked photo small enough to upload from a phone.
 */
(function (root) {
  const loaded = new Map();   // reference -> promise of a local object URL

  function url(ref) {
    if (!loaded.has(ref)) {
      const p = root.authStore.authFetch('/api/photos/' + ref.slice(6))
        .then((res) => { if (!res.ok) throw new Error('photo ' + res.status); return res.blob(); })
        .then((blob) => URL.createObjectURL(blob));
      p.catch(() => loaded.delete(ref));   // try again next time
      loaded.set(ref, p);
    }
    return loaded.get(ref);
  }

  function fill(el) {
    const attr = el.tagName === 'IMG' ? 'src' : el.tagName === 'A' ? 'href' : null;
    const ref = attr && el.getAttribute(attr);
    if (!ref || !ref.startsWith('photo:')) return;
    url(ref).then((u) => { if (el.getAttribute(attr) === ref) el.setAttribute(attr, u); }).catch(() => {});
  }

  const scan = (node) => {
    if (node.nodeType !== 1) return;
    fill(node);
    node.querySelectorAll('img[src^="photo:"], a[href^="photo:"]').forEach(fill);
  };

  /** A JPEG no longer than maxSide, or the file as it is when the browser cannot decode it. */
  function shrink(file, maxSide, quality) {
    const original = () => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    return new Promise((resolve, reject) => {
      const img = new Image();
      const source = URL.createObjectURL(file);
      const done = (result) => { URL.revokeObjectURL(source); resolve(result); };
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const g = canvas.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.drawImage(img, 0, 0, canvas.width, canvas.height);
        const small = canvas.toDataURL('image/jpeg', quality);
        if (scale < 1 || small.length < file.size * 4 / 3) done(small);
        else original().then(done, reject);
      };
      img.onerror = () => { URL.revokeObjectURL(source); original().then(resolve, reject); };
      img.src = source;
    });
  }

  /** The reference the server gives a picture, so a newly picked one can be compared with saved ones. */
  async function refOf(value) {
    if (!value.startsWith('data:') || !root.crypto || !root.crypto.subtle) return value;
    const digest = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return 'photo:' + Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  if (typeof MutationObserver !== 'undefined' && root.document) {
    new MutationObserver((list) => list.forEach((m) => {
      if (m.type === 'attributes') fill(m.target);
      else m.addedNodes.forEach(scan);
    })).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'href'] });
  }

  root.photos = { url, shrink, refOf, fill, clear: () => loaded.clear() };
})(typeof window !== 'undefined' ? window : globalThis);
