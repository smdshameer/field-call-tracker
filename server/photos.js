// Site photos and HM sheets live under their own KV keys, not inside the ticket list (one phone photo is several MB).
// A ticket field holds "photo:<sha-256 of the data URL>"; the KV key has the same name and holds the data URL.
// Keys are never changed or deleted, so older backups keep pointing at real photos.
const REF = /^photo:[0-9a-f]{64}$/;
const isData = (v) => typeof v === "string" && v.startsWith("data:");
const FIELDS = ["hmSignedSheet", "sitePhoto"];

export const photoRefs = (call) => [...FIELDS.map((f) => call[f]), ...(Array.isArray(call.sitePhotos) ? call.sitePhotos : [])].filter((v) => REF.test(v));

/** Replace every inline photo in the list with a reference. Returns { calls, extracted }. */
export async function extractPhotos(env, calls) {
  const done = new Map();   // data URL -> reference (the same photo is often in two fields)
  let extracted = 0;
  const store = async (data) => {
    if (!isData(data)) return data;
    let ref = done.get(data);
    if (!ref) {
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
      ref = "photo:" + [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
      await env.CALLS_KV.put(ref, data);   // stored before the list stops carrying it
      done.set(data, ref);
    }
    extracted++;
    return ref;
  };
  const out = [];
  for (const c of calls) {
    if (!c || !(FIELDS.some((f) => isData(c[f])) || (Array.isArray(c.sitePhotos) && c.sitePhotos.some(isData)))) { out.push(c); continue; }
    const next = { ...c };
    for (const f of FIELDS) if (isData(c[f])) next[f] = await store(c[f]);
    if (Array.isArray(c.sitePhotos)) {
      next.sitePhotos = [];
      for (const v of c.sitePhotos) next.sitePhotos.push(await store(v));
    }
    out.push(next);
  }
  return { calls: out, extracted };
}

/** The stored file as bytes, or null. Only images are shown in the page; anything else (a PDF sheet) is a download. */
export async function readPhoto(env, ref) {
  const data = REF.test(ref) ? await env.CALLS_KV.get(ref) : null;
  const m = data && /^data:([^;,]*)[^,]*;base64,/.exec(data);
  if (!m) return null;
  const bytes = Uint8Array.from(atob(data.slice(m[0].length)), (ch) => ch.charCodeAt(0));
  const image = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "image/bmp"].includes(m[1]);
  return { type: image ? m[1] : "application/octet-stream", attachment: !image, bytes };
}
