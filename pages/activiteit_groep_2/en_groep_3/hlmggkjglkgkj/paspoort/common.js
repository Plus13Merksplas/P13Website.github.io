/* Plus13 Paspoortbureau — gedeelde code voor index.html (begeleiding) en admin.html */
'use strict';
const PP = (() => {
  // De URL van de Apps Script web-app staat in config.js (leeg = demo-modus).
  const API_URL = String(window.PASPOORT_API_URL || 'https://script.google.com/macros/s/AKfycbxCW8Op466dkEKlh6qR_qkH_niqqogphLMVFVYBRpetPp-f-eOK6oYBf79QY3RWeKAi/exec').trim();

  const PT = 0.3528;           // 1 punt in mm
  const DPI = 300;             // drukresolutie
  const PHOTO_MAX = 1200;      // langste zijde van de bewaarde foto (px)
  const THUMB_MAX = 240;       // langste zijde van het voorbeeldje (px)
  const LINES = { achternaam: 'Achternaam', voornaam: 'Voornaam', groep: 'Groep', nummer: 'Nummer', nationaliteit: 'Nationaliteit' };
  const WIND = ['ZOO', 'NWW'];                // geldige nationaliteiten (intern heet het veld 'windrichting')
  const GROUPS = ['Groep 1', 'Groep 3', 'Groep 4', 'Groep 5', 'Groep 6', 'Groep 7', 'BGL'];  // geldige groepen, in deze volgorde (thema: het nummer 2 bestaat niet)
  /* 'groep 3', 'Groep3', 'GROEP 3', '3' → 'Groep 3'; 'bgl' → 'BGL'; al de rest → '' */
  function normGroup(v) {
    const s = String(v || '').trim(), m = /^(?:groep\s*)?([134567])$/i.exec(s);
    if (m) return 'Groep ' + m[1];
    return /^bgl$/i.test(s) ? 'BGL' : '';
  }
  const BG_SLOTS = [['zoo', 'ZOO'], ['nww', 'NWW'], ['', 'Zonder nationaliteit (reserve)']];
  const FONTS = ['Courier Prime', 'Special Elite', 'Archivo Narrow', 'Oswald', 'Inter'];
  const DEF = {
    w: 95, h: 66,
    photo: { x: 5, y: 15, w: 24, h: 31 },
    lockRatio: true,
    font: 'Courier Prime', color: '#1a1a1a', upper: true, nrPrefix: 'P13-', groepsvolgorde: '',
    fields: [],   // eigen velden: { name, type: 'lid' | 'vast', text, on, x, y, size, bold }
    decos: [],    // eigen afbeeldingen: { name, label, v, x, y, w, h, rot, opacity, layer: 'onder' | 'boven', on }
    lines: {
      // label = titel die voor de waarde komt ("Naam: Lotte"); leeg = geen titel
      achternaam: { on: true, x: 34, y: 22, size: 10, bold: true, label: 'Achternaam: ' },
      voornaam: { on: true, x: 34, y: 31, size: 10, bold: true, label: 'Naam: ' },
      groep: { on: true, x: 34, y: 40, size: 9, bold: false, label: 'Groep: ' },
      nummer: { on: true, x: 34, y: 49, size: 9, bold: false, label: '' },
      nationaliteit: { on: true, x: 34, y: 58, size: 9, bold: false, label: 'Nationaliteit: ' }
    }
  };
  const coll = new Intl.Collator('nl', { sensitivity: 'base', numeric: true });
  let role = 'begeleiding';

  /* ---------- kleine hulpjes ---------- */
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const makeKey = (v, a) => slug(v) + '_' + slug(a);
  const fullName = m => [m.voornaam, m.achternaam].filter(Boolean).join(' ');
  const num = (v, d) => (v === '' || v == null || isNaN(+v) ? d : +v);

  function mergeCfg(d) {
    const c = structuredClone(DEF);
    if (!d || typeof d !== 'object') return c;
    for (const k of Object.keys(DEF)) {
      if (!(k in d)) continue;
      if (k === 'lines') for (const l in c.lines) c.lines[l] = { ...c.lines[l], ...((d.lines || {})[l] || {}) };
      else if (k === 'photo') c.photo = { ...c.photo, ...d.photo };
      else if (k === 'fields' || k === 'decos') c[k] = Array.isArray(d[k]) ? d[k].filter(x => x && x.name) : [];
      else c[k] = d[k];
    }
    /* oudere ontwerpen: 'Tekst voor nationaliteit' (natLabel) wordt de titel van de regel nationaliteit */
    const nl = (d.lines || {}).nationaliteit;
    if (typeof d.natLabel === 'string' && !(nl && typeof nl.label === 'string')) c.lines.nationaliteit.label = d.natLabel;
    return c;
  }

  /* volgorde: groepsvolgorde uit de instellingen, dan alfabetisch op groep, voornaam, achternaam */
  function sortMembers(list, cfg) {
    let order = String(cfg.groepsvolgorde || '').split(/[,;\n]/).map(s => s.trim().toLowerCase()).filter(Boolean);
    if (!order.length) order = GROUPS.map(g => g.toLowerCase());
    const gi = g => { const i = order.indexOf(String(g || '').toLowerCase()); return i < 0 ? 999 : i; };
    return [...list].sort((a, b) => gi(a.groep) - gi(b.groep) || coll.compare(a.groep || '', b.groep || '') ||
      coll.compare(a.voornaam || '', b.voornaam || '') || coll.compare(a.achternaam || '', b.achternaam || ''));
  }
  const numberMap = (list, cfg) => new Map(sortMembers(list, cfg).map((m, i) => [m.key, i + 1]));

  /* ---------- backend ---------- */
  const codeKey = () => 'pp-code-' + role;
  function getCode() { try { return localStorage.getItem(codeKey()) || ''; } catch { return memCode; } }
  let memCode = '';
  function setCode(c) { memCode = c; try { localStorage.setItem(codeKey(), c); } catch { } }

  async function api(action, data = {}) {
    if (!API_URL) return demo(action, data);
    let res;
    try {
      res = await fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...data, action, code: getCode() }) });
    } catch { throw new Error('Geen verbinding met de Google-backend.'); }
    let j;
    try { j = await res.json(); } catch { throw new Error('Onverwacht antwoord van de backend (is de web-app gedeeld met "Iedereen"?).'); }
    if (!j.ok) throw new Error(j.error || 'Onbekende fout.');
    return j;
  }

  /* Toont het code-scherm tot de code klopt; geeft het eerste 'list'-antwoord terug. */
  async function boot(pageRole) {
    role = pageRole;
    if (!API_URL) { const d = document.getElementById('demo'); if (d) d.hidden = false; return api('list'); }
    const tryList = async () => { const r = await api('list'); if (role === 'admin' && r.role !== 'admin') throw new Error('Dit is niet de admincode.'); return r; };
    if (getCode()) { try { return await tryList(); } catch { } }
    const ov = document.getElementById('login'), form = document.getElementById('loginForm'), msg = document.getElementById('loginMsg');
    ov.hidden = false;
    document.getElementById('loginCode').focus();
    return new Promise(resolve => {
      form.addEventListener('submit', async e => {
        e.preventDefault();
        setCode(document.getElementById('loginCode').value.trim());
        msg.textContent = 'Controleren…';
        try { const r = await tryList(); ov.hidden = true; resolve(r); } catch (err) { msg.textContent = err.message; }
      });
    });
  }

  /* ---------- demo-modus: alles in deze browser, zonder Google ---------- */
  const DEMO = 'pp-demo-v1', demoPhotos = new Map();
  function demoState() {
    try { const s = JSON.parse(localStorage.getItem(DEMO)); if (s) return s; } catch { }
    const names = [['Groep 1', 'Lotte', 'Peeters'], ['Groep 1', 'Wout', 'Janssens'], ['Groep 3', 'Fien', 'Maes'], ['Groep 3', 'Jules', 'Wouters'], ['Groep 4', 'Nora', 'Claes'], ['BGL', 'Mats', 'Goossens']];
    return { config: null, bgs: {}, members: names.map(([g, v, a], i) => ({ ...blank(v, a, g), windrichting: WIND[i % 2] })) };
  }
  const blank = (voornaam, achternaam, groep, extra) => ({ key: makeKey(voornaam, achternaam), voornaam, achternaam, groep, cx: 0.5, cy: 0.4, zoom: 1, klaar: false, heeftFoto: false, thumb: '', bijgewerkt: '', extra: extra || {} });
  function demoSave(s) { try { localStorage.setItem(DEMO, JSON.stringify(s)); } catch { } }
  async function demo(action, r) {
    await new Promise(res => setTimeout(res, 120));
    const s = demoState(), find = k => s.members.find(m => m.key === k);
    switch (action) {
      case 'list': { const b = s.bgs || {}; return { ok: true, role: 'admin', config: s.config, bgVersions: { '': b[''] ? b['']._v : '', zoo: b.zoo ? b.zoo._v : '', nww: b.nww ? b.nww._v : '' }, members: s.members }; }
      case 'photo': return { ok: true, data: demoPhotos.get(r.key) || (find(r.key) || {}).thumb || null };
      case 'bg': { const b = (s.bgs || {})[r.variant || '']; return { ok: true, data: b ? b.data : null }; }
      case 'asset': return { ok: true, data: (s.assets || {})[r.name] || null };
      case 'setAsset': s.assets = s.assets || {}; if (r.data) s.assets[r.name] = r.data; else delete s.assets[r.name]; demoSave(s); return { ok: true };
      case 'save': {
        const m = find(r.key); if (!m) throw new Error('Lid niet gevonden.');
        if (r.photo) { demoPhotos.set(m.key, r.photo); m.heeftFoto = true; m.thumb = r.thumb || ''; }
        for (const k of ['cx', 'cy', 'zoom']) if (typeof r[k] === 'number') m[k] = r[k];
        if (typeof r.klaar === 'boolean') m.klaar = r.klaar;
        if (r.extra) m.extra = { ...(m.extra || {}), ...r.extra };
        m.bijgewerkt = new Date().toISOString(); demoSave(s); return { ok: true, member: m };
      }
      case 'setConfig': s.config = r.config; demoSave(s); return { ok: true };
      case 'setBg': { s.bgs = s.bgs || {}; const v = r.data ? String(Date.now()) : ''; if (r.data) s.bgs[r.variant || ''] = { data: r.data, _v: v }; else delete s.bgs[r.variant || '']; demoSave(s); return { ok: true, bgVersion: v }; }
      case 'addMembers': {
        let added = 0, skipped = 0;
        for (const x of r.rows || []) { const k = makeKey(x.voornaam, x.achternaam); if (!x.voornaam || find(k)) { skipped++; continue; } s.members.push({ ...blank(x.voornaam, x.achternaam, x.groep || '', x.extra), windrichting: x.windrichting || '' }); added++; }
        demoSave(s); return { ok: true, added, skipped };
      }
      case 'updateMember': {
        const m = find(r.key); if (!m) throw new Error('Lid niet gevonden.');
        const nk = makeKey(r.voornaam, r.achternaam);
        if (nk !== m.key && find(nk)) throw new Error('Er bestaat al een lid met die naam.');
        if (demoPhotos.has(m.key)) { demoPhotos.set(nk, demoPhotos.get(m.key)); demoPhotos.delete(m.key); }
        Object.assign(m, { key: nk, voornaam: r.voornaam, achternaam: r.achternaam, groep: r.groep });
        if (r.windrichting !== undefined) m.windrichting = r.windrichting;
        if (r.extra) m.extra = { ...(m.extra || {}), ...r.extra };
        demoSave(s); return { ok: true, member: m };
      }
      case 'deleteMember': s.members = s.members.filter(m => m.key !== r.key); demoPhotos.delete(r.key); demoSave(s); return { ok: true };
    }
    throw new Error('Onbekende actie.');
  }

  /* ---------- afbeeldingen ---------- */
  const imgCache = new Map();
  function loadImg(src) {
    if (!src) return Promise.resolve(null);
    if (!imgCache.has(src)) imgCache.set(src, new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }));
    return imgCache.get(src);
  }
  /* achtergronden per nationaliteit → { zoo, nww, '' } (Image of null) */
  const bgVersions = r => r.bgVersions || { '': r.bgVersion || '' };
  const bgCache = new Map();
  async function loadBgs(vers) {
    const out = {};
    await Promise.all(BG_SLOTS.map(async ([k]) => {
      const v = (vers || {})[k]; if (!v) { out[k] = null; return; }
      const ck = k + '|' + v;
      if (!bgCache.has(ck)) bgCache.set(ck, api('bg', { variant: k }).then(r => loadImg(r.data)).catch(() => null));
      out[k] = await bgCache.get(ck);
    }));
    return out;
  }
  const normWind = v => { const w = String(v || '').trim().toUpperCase(); return WIND.includes(w) ? w : ''; };
  /* het lid zijn achtergrond: die van zijn nationaliteit, anders de reserve */
  const bgFor = (bgs, m) => (bgs && (bgs[String((m && m.windrichting) || '').toLowerCase()] || bgs[''])) || null;

  /* eigen afbeeldingen van het ontwerp → Map(naam → Image) */
  const decoCache = new Map();
  async function loadDecos(cfg) {
    const out = new Map();
    await Promise.all(cfg.decos.map(async d => {
      const ck = d.name + '|' + d.v;
      if (!decoCache.has(ck)) decoCache.set(ck, api('asset', { name: d.name }).then(r => loadImg(r.data)).catch(() => null));
      out.set(d.name, await decoCache.get(ck));
    }));
    return out;
  }
  function scaleTo(img, max, type, q) {
    const iw = img.naturalWidth, ih = img.naturalHeight, r = Math.min(1, max / Math.max(iw, ih));
    const c = document.createElement('canvas'); c.width = Math.round(iw * r); c.height = Math.round(ih * r);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL(type, q);
  }
  /* Een gekozen/geplakte foto → PNG (max 1200 px) om te bewaren + klein JPG-voorbeeldje. */
  async function prepareFile(file) {
    if (!file || !/^image\//.test(file.type || 'image/')) throw new Error('Dat is geen afbeelding.');
    const url = URL.createObjectURL(file);
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Deze afbeelding kan niet gelezen worden. Gebruik een JPG of PNG.')); i.src = url; });
    const photo = scaleTo(img, PHOTO_MAX, 'image/png');
    const thumb = scaleTo(img, THUMB_MAX, 'image/jpeg', 0.8);
    URL.revokeObjectURL(url);
    return { photo, thumb, img: await loadImg(photo) };
  }

  /* ---------- uitsnede ----------
     Een uitsnede is relatief: cx/cy = welk punt van de foto (0–1) in het midden van het kader staat,
     zoom = hoeveel keer groter dan 'net vullend'. Zo blijft elke uitsnede kloppen als het kader
     groter, kleiner of anders van vorm wordt. */
  function placeImage(img, box, crop) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const k = Math.max(box.w / iw, box.h / ih) * Math.max(1, num(crop && crop.zoom, 1));
    const dw = iw * k, dh = ih * k;
    let dx = box.x + box.w / 2 - num(crop && crop.cx, 0.5) * dw;
    let dy = box.y + box.h / 2 - num(crop && crop.cy, 0.4) * dh;
    dx = Math.min(box.x, Math.max(box.x + box.w - dw, dx));
    dy = Math.min(box.y, Math.max(box.y + box.h - dh, dy));
    return { dx, dy, dw, dh };
  }
  function clampCrop(img, box, crop) {
    const p = placeImage(img, box, crop);
    crop.cx = (box.x + box.w / 2 - p.dx) / p.dw;
    crop.cy = (box.y + box.h / 2 - p.dy) / p.dh;
  }

  /* ---------- tekenen ---------- */
  function silhouette(c, b) {
    c.fillStyle = '#d9d3c7'; c.fillRect(b.x, b.y, b.w, b.h);
    c.fillStyle = '#b8b0a2';
    c.beginPath(); c.arc(b.x + b.w / 2, b.y + b.h * 0.38, b.w * 0.22, 0, 7); c.fill();
    c.beginPath(); c.ellipse(b.x + b.w / 2, b.y + b.h * 1.02, b.w * 0.42, b.h * 0.36, 0, Math.PI, 0); c.fill();
  }
  function defaultBg(c, s, cfg) {
    const W = cfg.w * s, H = cfg.h * s;
    const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#f3eee4'); g.addColorStop(1, '#e6ddcd');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(92,20,39,.08)'; c.lineWidth = 0.25 * s;
    for (let r = 6; r < cfg.w; r += 4) { c.beginPath(); c.arc(W * 0.85, H * 0.75, r * s, 0, 7); c.stroke(); }
    c.fillStyle = '#5c1427'; c.fillRect(0, 0, W, 10 * s);
    c.fillStyle = '#d6a943'; c.font = `700 ${4.2 * s}px Oswald,sans-serif`; c.textBaseline = 'middle';
    c.fillText('PASPOORT · PASSPORT', 5 * s, 5.2 * s);
    c.fillStyle = 'rgba(0,0,0,.45)'; c.font = `400 ${2.2 * s}px Inter,sans-serif`; c.textBaseline = 'alphabetic';
    for (const t of textItems(cfg, {}, 1)) if (t.label && !t.titled) c.fillText(t.label.toUpperCase(), t.l.x * s, (t.l.y - t.l.size * PT - 1.2) * s);
  }

  /* alle tekstvelden: de vier vaste + eigen velden. key: 'achternaam' … of 'f:<naam>' */
  function textItems(cfg, m, nr) {
    const nat = normWind(m.windrichting);
    const pre = k => String((cfg.lines[k] || {}).label || '');
    /* met een titel "Groep: " schrijven we "Groep: 3" in plaats van "Groep: Groep 3" */
    const grp = pre('groep') ? String(m.groep || '').replace(/^groep\s*/i, '') : m.groep;
    const vals = { achternaam: m.achternaam, voornaam: m.voornaam, groep: grp, nummer: cfg.nrPrefix + String(nr).padStart(3, '0'), nationaliteit: nat };
    const out = [];
    for (const k of Object.keys(LINES)) { const l = cfg.lines[k]; if (l && l.on) out.push({ key: k, l, text: vals[k] ? pre(k) + vals[k] : '', label: pre(k) ? pre(k).trim() : LINES[k], titled: !!pre(k) }); }
    for (const f of cfg.fields) if (f.on) out.push({ key: 'f:' + f.name, l: f, text: f.type === 'vast' ? f.text : ((m.extra || {})[f.name]), label: f.type === 'vast' ? '' : f.name });
    return out;
  }
  const lineObj = (cfg, key) => key.startsWith('f:') ? cfg.fields.find(f => f.name === key.slice(2)) : cfg.lines[key];

  function drawDeco(c, s, d, img, edit) {
    const x = d.x * s, y = d.y * s, w = d.w * s, h = d.h * s;
    c.save(); c.globalAlpha = Math.max(0, Math.min(1, num(d.opacity, 100) / 100));
    c.translate(x + w / 2, y + h / 2); c.rotate(num(d.rot, 0) * Math.PI / 180);
    if (img) c.drawImage(img, -w / 2, -h / 2, w, h);
    else if (edit) { c.fillStyle = 'rgba(59,130,246,.15)'; c.fillRect(-w / 2, -h / 2, w, h); }
    c.restore();
    return { x, y, w, h };
  }

  /* Tekent één paspoort. s = pixels per mm. mode: 'screen' | 'print' | 'edit'. Geeft de kaders terug (in px). */
  function draw(c, s, cfg, o) {
    const { img = null, m = {}, nr = 1, mode = 'screen', decos = new Map() } = o;
    const bg = o.bgs ? bgFor(o.bgs, m) : (o.bg || null);
    const dBoxes = {}, edit = mode === 'edit';
    const layer = L => { for (const d of cfg.decos) if (d.on !== false && (d.layer || 'boven') === L) dBoxes[d.name] = drawDeco(c, s, d, decos.get(d.name), edit); };
    const crop = o.crop || m;
    const W = cfg.w * s, H = cfg.h * s;
    c.clearRect(0, 0, W, H);
    if (bg) c.drawImage(bg, 0, 0, W, H); else defaultBg(c, s, cfg);
    layer('onder');
    const box = { x: cfg.photo.x * s, y: cfg.photo.y * s, w: cfg.photo.w * s, h: cfg.photo.h * s };
    c.save(); c.beginPath(); c.rect(box.x, box.y, box.w, box.h); c.clip();
    if (img) { const p = placeImage(img, box, crop); c.drawImage(img, p.dx, p.dy, p.dw, p.dh); }
    else if (mode !== 'print') silhouette(c, box);
    c.restore();
    if (!img && mode === 'print') { c.strokeStyle = '#999'; c.lineWidth = 0.2 * s; c.strokeRect(box.x, box.y, box.w, box.h); }

    const boxes = { photo: box, lines: {}, decos: dBoxes };
    c.fillStyle = cfg.color; c.textBaseline = 'alphabetic';
    for (const it of textItems(cfg, m, nr)) {
      const l = it.l, k = it.key;
      let t = String(it.text || (edit ? (it.label || it.key.replace(/^f:/, '')) : ''));
      if (!t) continue;
      if (cfg.upper) t = t.toLocaleUpperCase('nl');
      const fam = `"${cfg.font}",monospace`, wt = l.bold ? 700 : 400, max = W - l.x * s - 2 * s;
      let fs = l.size * PT * s;
      c.font = `${wt} ${fs}px ${fam}`;
      while (c.measureText(t).width > max && fs > 3 * s) { fs *= 0.95; c.font = `${wt} ${fs}px ${fam}`; }
      c.fillText(t, l.x * s, l.y * s);
      boxes.lines[k] = { x: l.x * s, y: l.y * s - fs * 0.85, w: Math.max(c.measureText(t).width, 4 * s), h: fs * 1.1 };
    }
    layer('boven');
    if (edit) {
      c.save(); c.setLineDash([5, 4]); c.lineWidth = Math.max(1.5, 0.25 * s); c.strokeStyle = '#3b82f6'; c.fillStyle = '#3b82f6';
      for (const n in dBoxes) { const b = dBoxes[n], hs = 3 * s; c.strokeRect(b.x, b.y, b.w, b.h); c.setLineDash([]); c.fillRect(b.x + b.w - hs / 2, b.y + b.h - hs / 2, hs, hs); c.setLineDash([5, 4]); }
      c.restore();
      c.save(); c.setLineDash([5, 4]); c.lineWidth = Math.max(1.5, 0.25 * s); c.strokeStyle = '#d6a943';
      c.strokeRect(box.x, box.y, box.w, box.h);
      for (const k in boxes.lines) { const b = boxes.lines[k]; c.strokeRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4); }
      c.setLineDash([]); c.fillStyle = '#d6a943'; const hs = 3 * s;
      c.fillRect(box.x + box.w - hs / 2, box.y + box.h - hs / 2, hs, hs);
      c.restore();
    }
    return boxes;
  }

  async function fontsReady(cfg) {
    try { await Promise.all([document.fonts.load(`700 20px "${cfg.font}"`), document.fonts.load(`400 20px "${cfg.font}"`), document.fonts.load('700 20px Oswald')]); } catch { }
  }

  return { GROUPS, normGroup, WIND, BG_SLOTS, bgVersions, loadBgs, normWind, bgFor, textItems, lineObj, loadDecos, isDemo: !API_URL, PT, DPI, LINES, FONTS, DEF, esc, slug, makeKey, fullName, num, mergeCfg, sortMembers, numberMap, api, boot, loadImg, prepareFile, placeImage, clampCrop, draw, fontsReady };
})();
