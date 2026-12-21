/* Plus13 Paspoortbureau — adminpagina: ontwerp, ledenlijst, overzicht en PDF */
'use strict';
(() => {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const lcv = $('#lcv');
  const RATIO = 45 / 35; // pasfoto hoogte / breedte
  let cfg = PP.mergeCfg(null), members = [], bgs = {}, decos = new Map();
  const own = () => cfg.fields.filter(f => f.type !== 'vast');
  let prevKey = '', prevStamp = null, prevImg = null, boxes = null, drag = null;

  /* ---------- gegevens ---------- */
  async function start(r) {
    cfg = PP.mergeCfg(r.config);
    bgs = await PP.loadBgs(PP.bgVersions(r));
    await PP.fontsReady(cfg);
    decos = await PP.loadDecos(cfg);
    renderCustom(); renderDecoList();
    setMembers(r.members || []);
    fillInputs(); drawLayout(); renderAll();
  }
  function setMembers(list) {
    members = list;
    const nDone = members.filter(m => m.klaar).length;
    $('#pDone').textContent = nDone; $('#pTot').textContent = `/ ${members.length} klaar`;
    $('#pBar').style.width = (members.length ? nDone / members.length * 100 : 0) + '%';
    const withPhoto = PP.sortMembers(members, cfg).filter(m => m.heeftFoto);
    if (!members.some(m => m.key === prevKey)) prevKey = (withPhoto[0] || PP.sortMembers(members, cfg)[0] || {}).key || '';
    $('#prevSel').innerHTML = PP.sortMembers(members, cfg).map(m => `<option value="${PP.esc(m.key)}">${PP.esc(PP.fullName(m))}${m.windrichting ? ' · ' + PP.esc(m.windrichting) : ''}${m.heeftFoto ? '' : ' (geen foto)'}</option>`).join('') || '<option value="">Voorbeeldlid</option>';
    $('#prevSel').value = prevKey;
    const pm = members.find(x => x.key === prevKey), stamp = prevKey + '|' + (pm ? pm.bijgewerkt : '');
    if (stamp !== prevStamp) { prevStamp = stamp; loadPrev(); }
    if (!tableDirty()) renderTable();
    renderExportInfo();
    updateBgSlots();
  }
  async function reload() { setMembers((await PP.api('list')).members || []); renderAll(); }

  /* ---------- ontwerp-canvas ---------- */
  async function loadPrev() {
    const m = members.find(x => x.key === prevKey);
    prevImg = m && m.thumb ? await PP.loadImg(m.thumb) : null;
    drawLayout();
    if (m && m.heeftFoto) {
      try { const d = (await PP.api('photo', { key: m.key })).data; if (prevKey === m.key && d) { prevImg = (await PP.loadImg(d)) || prevImg; drawLayout(); } } catch { }
    }
  }
  function drawLayout() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    lcv.width = Math.round((lcv.clientWidth || 700) * dpr);
    lcv.height = Math.round(lcv.width * cfg.h / cfg.w);
    const m0 = members.find(x => x.key === prevKey) || { voornaam: 'Lotte', achternaam: 'Peeters', groep: 'Rakkers' };
    const m = $('#prevWind').value ? { ...m0, windrichting: $('#prevWind').value } : m0;
    boxes = PP.draw(lcv.getContext('2d'), lcv.width / cfg.w, cfg, { bgs, decos, img: prevImg, m, nr: PP.numberMap(members, cfg).get(m.key) || 1, mode: 'edit' });
  }
  const pos = e => { const r = lcv.getBoundingClientRect(); return { x: (e.clientX - r.left) * lcv.width / r.width, y: (e.clientY - r.top) * lcv.height / r.height }; };
  const inside = (p, b, pad = 0) => b && p.x >= b.x - pad && p.y >= b.y - pad && p.x <= b.x + b.w + pad && p.y <= b.y + b.h + pad;
  function hit(p) {
    if (!boxes) return null;
    const s = lcv.width / cfg.w, b = boxes.photo, hs = 3 * s;
    const corner = r => Math.abs(p.x - (r.x + r.w)) < hs && Math.abs(p.y - (r.y + r.h)) < hs;
    const ds = L => cfg.decos.filter(d => d.on !== false && (d.layer || 'boven') === L && boxes.decos[d.name]).reverse();
    for (const d of ds('boven').concat(ds('onder'))) if (corner(boxes.decos[d.name])) return { t: 'decoResize', n: d.name };
    if (corner(b)) return { t: 'resize' };
    for (const d of ds('boven')) if (inside(p, boxes.decos[d.name])) return { t: 'deco', n: d.name };
    for (const k in boxes.lines) if (inside(p, boxes.lines[k], 3)) return { t: 'line', k };
    if (inside(p, b)) return { t: 'photo' };
    for (const d of ds('onder')) if (inside(p, boxes.decos[d.name])) return { t: 'deco', n: d.name };
    return null;
  }
  const decoBy = n => cfg.decos.find(d => d.name === n);
  const r2 = v => Math.round(v * 2) / 2, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  lcv.addEventListener('pointerdown', e => {
    const p = pos(e), h = hit(p); if (!h) return;
    drag = { ...h, sx: p.x, sy: p.y, photo: { ...cfg.photo }, line: h.k ? { ...PP.lineObj(cfg, h.k) } : null, deco: h.n ? { ...decoBy(h.n) } : null };
    lcv.setPointerCapture(e.pointerId); e.preventDefault();
  });
  lcv.addEventListener('pointermove', e => {
    const p = pos(e);
    if (!drag) { const h = hit(p); lcv.style.cursor = !h ? '' : /resize/i.test(h.t) ? 'nwse-resize' : 'move'; return; }
    const s = lcv.width / cfg.w, dx = (p.x - drag.sx) / s, dy = (p.y - drag.sy) / s, o = drag.photo;
    if (drag.t === 'photo') { cfg.photo.x = clamp(r2(o.x + dx), 0, cfg.w - o.w); cfg.photo.y = clamp(r2(o.y + dy), 0, cfg.h - o.h); }
    else if (drag.t === 'resize') {
      let w = clamp(r2(o.w + dx), 5, cfg.w - o.x), h = cfg.lockRatio ? r2(w * RATIO) : clamp(r2(o.h + dy), 5, cfg.h - o.y);
      if (h > cfg.h - o.y) { h = cfg.h - o.y; if (cfg.lockRatio) w = r2(h / RATIO); }
      cfg.photo.w = w; cfg.photo.h = h;
    } else if (drag.t === 'line') { const l = PP.lineObj(cfg, drag.k); l.x = clamp(r2(drag.line.x + dx), 0, cfg.w - 2); l.y = clamp(r2(drag.line.y + dy), 2, cfg.h); }
    else if (drag.t === 'deco') { const d = decoBy(drag.n), o2 = drag.deco; d.x = clamp(r2(o2.x + dx), -o2.w / 2, cfg.w - o2.w / 2); d.y = clamp(r2(o2.y + dy), -o2.h / 2, cfg.h - o2.h / 2); }
    else if (drag.t === 'decoResize') { const d = decoBy(drag.n), o2 = drag.deco; d.w = Math.max(2, r2(o2.w + dx)); d.h = Math.round(d.w * o2.h / o2.w * 10) / 10; }
    changed();
  });
  const endDrag = () => { drag = null; };
  lcv.addEventListener('pointerup', endDrag); lcv.addEventListener('pointercancel', endDrag);
  $('#prevWind').addEventListener('change', drawLayout);
  $('#prevSel').addEventListener('change', e => { prevKey = e.target.value; prevStamp = null; setMembers(members); });

  /* ---------- instellingen-velden ---------- */
  const getP = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  function setP(o, p, v) { const ks = p.split('.'); let a = o; for (const k of ks.slice(0, -1)) a = a[k]; a[ks[ks.length - 1]] = v; }
  const numIn = (k, l, st = '0.5') => `<label>${l}<input type="number" step="${st}" data-k="${k}"></label>`;
  const chk = (k, l) => `<label class="ck"><input type="checkbox" data-k="${k}">${l}</label>`;
  $('#fSize').innerHTML = numIn('w', 'Breedte') + numIn('h', 'Hoogte') + numIn('printW', 'Breedte bij afdrukken', '0.1');
  $('#fPhoto').innerHTML = numIn('photo.x', 'Links') + numIn('photo.y', 'Boven') + numIn('photo.w', 'Breedte') + numIn('photo.h', 'Hoogte') + chk('lockRatio', 'Pasfoto 35:45');
  $('#fLines').innerHTML = Object.keys(PP.LINES).map(k => `<div class="f lnrow">${chk(`lines.${k}.on`, PP.LINES[k])}<label>Titel<input data-k="lines.${k}.label" placeholder="geen titel"></label>${numIn(`lines.${k}.x`, 'Links')}${numIn(`lines.${k}.y`, 'Basislijn')}${numIn(`lines.${k}.size`, 'Grootte')}${chk(`lines.${k}.bold`, 'Vet')}</div>`).join('');
  $('#fFont').innerHTML = `<label>Lettertype<select data-k="font">${PP.FONTS.map(f => `<option>${f}</option>`).join('')}</select></label><label>Kleur<input type="color" data-k="color"></label><label>Nummer-prefix<input data-k="nrPrefix"></label>${chk('upper', 'HOOFDLETTERS')}`;

  function fillInputs() {
    for (const i of $$('[data-k]')) {
      if (i === document.activeElement) continue;
      const v = getP(cfg, i.dataset.k);
      if (i.type === 'checkbox') i.checked = !!v; else i.value = v ?? '';
    }
    const px = [Math.round(cfg.w / 25.4 * PP.DPI), Math.round(cfg.h / 25.4 * PP.DPI)];
    $('#bgHint').textContent = `Exporteer elke achtergrond in Krita op ${cfg.w} × ${cfg.h} mm aan 300 dpi = ${px[0]} × ${px[1]} pixels. Elk lid krijgt automatisch de achtergrond van zijn nationaliteit (ZOO of NWW); wie (nog) geen nationaliteit heeft, krijgt de reserve.`;
    updateBgSlots();
  }
  document.addEventListener('input', e => {
    const i = e.target.closest('[data-k]'); if (!i) return;
    const k = i.dataset.k;
    let v = i.type === 'checkbox' ? i.checked : i.type === 'number' ? parseFloat(i.value) : i.value;
    if (i.type === 'number' && isNaN(v)) return;
    setP(cfg, k, v);
    const dm = /^decos\.(\d+)\.(w|h)$/.exec(k), dd = dm && cfg.decos[+dm[1]], di = dd && decos.get(dd.name);
    if (di && dm[2] === 'w') dd.h = Math.round(v * di.naturalHeight / di.naturalWidth * 10) / 10;
    if (di && dm[2] === 'h') dd.w = Math.round(v * di.naturalWidth / di.naturalHeight * 10) / 10;
    if (/^fields\.\d+\.type$/.test(k)) { renderCustom(); renderTable(); }
    if (cfg.lockRatio && (k === 'photo.w' || k === 'lockRatio')) cfg.photo.h = r2(cfg.photo.w * RATIO);
    if (cfg.lockRatio && k === 'photo.h') cfg.photo.w = r2(cfg.photo.h / RATIO);
    if (k === 'font') PP.fontsReady(cfg).then(() => { drawLayout(); renderAll(); });
    if (k === 'groepsvolgorde') { setMembers(members); }
    changed();
  });

  let gT, sT, saving = Promise.resolve();
  function changed() {
    fillInputs(); drawLayout();
    clearTimeout(gT); gT = setTimeout(() => { renderAll(); renderExportInfo(); }, 250);
    $('#saved').textContent = 'Wijzigingen nog niet bewaard…';
    clearTimeout(sT); sT = setTimeout(saveCfg, 900);
  }
  function saveCfg() {
    const snap = structuredClone(cfg);
    saving = saving.then(async () => {
      try { await PP.api('setConfig', { config: snap }); $('#saved').textContent = 'Ontwerp bewaard. Alle paspoorten zijn bijgewerkt.'; }
      catch (e) { $('#saved').textContent = 'Bewaren mislukt: ' + e.message; }
    });
  }

  /* ---------- eigen velden ---------- */
  function renderCustom() {
    $('#fCustom').innerHTML = cfg.fields.map((f, i) => `<div class="f lnrow">${chk(`fields.${i}.on`, PP.esc(f.name))}` +
      `<label>Soort<select data-k="fields.${i}.type"><option value="lid">Per lid</option><option value="vast">Vaste tekst</option></select></label>` +
      (f.type === 'vast' ? `<label style="grid-column:span 2">Tekst<input data-k="fields.${i}.text"></label>` : '') +
      `${numIn(`fields.${i}.x`, 'Links')}${numIn(`fields.${i}.y`, 'Basislijn')}${numIn(`fields.${i}.size`, 'Grootte')}${chk(`fields.${i}.bold`, 'Vet')}` +
      `<button class="btn sm danger" type="button" data-delf="${i}">Verwijder</button></div>`).join('');
    $('#xCols').textContent = own().length ? own().map(f => f.name).join(';') : '(nog geen)';
    fillInputs();
  }
  $('#nfAdd').addEventListener('click', () => {
    const name = $('#nfName').value.trim().replace(/\s+/g, ' '), type = $('#nfType').value;
    const taken = cfg.fields.map(f => f.name.toLowerCase()).concat(Object.values(PP.LINES).map(x => x.toLowerCase()), Object.keys(PP.LINES));
    if (!name) { $('#nfMsg').textContent = 'Geef het veld een naam.'; return; }
    if (taken.includes(name.toLowerCase())) { $('#nfMsg').textContent = `Er bestaat al een veld "${name}".`; return; }
    const lowest = Math.max(...PP.textItems(cfg, {}, 1).map(t => t.l.y), 0);
    cfg.fields.push({ name, type, text: type === 'vast' ? name : '', on: true, x: cfg.lines.nummer.x, y: Math.min(cfg.h - 3, r2(lowest + 9)), size: 9, bold: false });
    $('#nfName').value = ''; $('#nfMsg').textContent = `Veld "${name}" toegevoegd. Sleep het in het ontwerp naar de juiste plek.`;
    renderCustom(); renderTable(); changed();
  });
  $('#nfName').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#nfAdd').click(); } });
  $('#fCustom').addEventListener('click', e => {
    const b = e.target.closest('[data-delf]'); if (!b) return;
    const f = cfg.fields[+b.dataset.delf];
    if (!confirm(`Veld "${f.name}" verwijderen? Ingevulde waarden blijven in de Sheet staan, maar komen niet meer op het paspoort.`)) return;
    cfg.fields.splice(+b.dataset.delf, 1); renderCustom(); renderTable(); changed();
  });

  /* ---------- eigen afbeeldingen ---------- */
  function renderDecoList() {
    $('#fDecos').innerHTML = cfg.decos.map((d, i) => `<div class="f lnrow">${chk(`decos.${i}.on`, PP.esc(d.label || d.name))}` +
      `${numIn(`decos.${i}.x`, 'Links')}${numIn(`decos.${i}.y`, 'Boven')}${numIn(`decos.${i}.w`, 'Breedte')}${numIn(`decos.${i}.h`, 'Hoogte')}` +
      `${numIn(`decos.${i}.rot`, 'Draaiing °', '1')}${numIn(`decos.${i}.opacity`, 'Dekking %', '5')}` +
      `<label>Laag<select data-k="decos.${i}.layer"><option value="boven">Boven alles</option><option value="onder">Onder foto en tekst</option></select></label>` +
      `<button class="btn sm danger" type="button" data-deld="${i}">Verwijder</button></div>`).join('');
    fillInputs();
  }
  const readData = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
  $('#decoFile').addEventListener('change', async e => {
    const files = [...e.target.files]; e.target.value = '';
    for (const f of files) {
      $('#decoMsg').textContent = `${f.name} uploaden…`;
      try {
        let data = await readData(f);
        let img = await PP.loadImg(data); if (!img) throw new Error('kan niet gelezen worden');
        if (Math.max(img.naturalWidth, img.naturalHeight) > 2400) {
          const r = 2400 / Math.max(img.naturalWidth, img.naturalHeight), c = document.createElement('canvas');
          c.width = Math.round(img.naturalWidth * r); c.height = Math.round(img.naturalHeight * r); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          data = c.toDataURL('image/png'); img = await PP.loadImg(data);
        }
        const label = f.name.replace(/\.[^.]+$/, '');
        const name = ('deco_' + (PP.slug(label).slice(0, 40) || 'afbeelding') + '_' + Date.now().toString(36)).replace(/[^a-z0-9_-]/g, '');
        await PP.api('setAsset', { name, data });
        const w = Math.min(20, cfg.w / 3), h = Math.round(w * img.naturalHeight / img.naturalWidth * 10) / 10;
        cfg.decos.push({ name, label, v: String(Date.now()), on: true, x: r2(cfg.w - w - 6), y: r2(Math.max(0, cfg.h - h - 6)), w, h, rot: 0, opacity: 100, layer: 'boven' });
        decos.set(name, img);
        renderDecoList(); changed();
        $('#decoMsg').textContent = `${label} staat op elk paspoort. Sleep het blauwe kader naar de juiste plek.`;
      } catch (err) { $('#decoMsg').textContent = `${f.name}: upload mislukt (${err.message}).`; }
    }
  });
  $('#fDecos').addEventListener('click', e => {
    const b = e.target.closest('[data-deld]'); if (!b) return;
    const d = cfg.decos[+b.dataset.deld];
    if (!confirm(`Afbeelding "${d.label || d.name}" van alle paspoorten verwijderen?`)) return;
    cfg.decos.splice(+b.dataset.deld, 1); decos.delete(d.name); renderDecoList(); changed();
    PP.api('setAsset', { name: d.name, data: null }).catch(() => { });
  });

  /* ---------- achtergronden per nationaliteit ---------- */
  $('#bgSlots').innerHTML = PP.BG_SLOTS.map(([k, label]) => `<div class="bgslot" data-slot="${k}"><b>${label.split(' ')[0] === 'Zonder' ? 'Reserve' : label}</b><span class="st"></span>` +
    `<label class="file sm">Uploaden<input type="file" accept="image/png,image/jpeg" data-bgup="${k}"></label>` +
    `<button class="btn alt sm" type="button" data-bgfit="${k}" hidden>Afmetingen overnemen</button><button class="btn sm danger" type="button" data-bgdel="${k}" hidden>Verwijderen</button></div>`).join('');
  function updateBgSlots() {
    for (const [k, label] of PP.BG_SLOTS) {
      const el = document.querySelector(`.bgslot[data-slot="${k}"]`), img = bgs[k], st = el.querySelector('.st');
      const off = img && Math.abs(img.naturalWidth / img.naturalHeight - cfg.w / cfg.h) > 0.01;
      const n = k ? members.filter(m => (m.windrichting || '').toLowerCase() === k).length : members.filter(m => !m.windrichting).length;
      st.textContent = img ? `${img.naturalWidth} × ${img.naturalHeight} px · ${n} leden` + (off ? ' · andere verhouding dan het paspoort, wordt uitgerekt' : '')
        : k ? `nog niet geüpload · ${n} leden krijgen nu de reserve` : `voor leden zonder nationaliteit (${n}) · nu het voorlopige ontwerp`;
      st.classList.toggle('warn', !!off || (!img && n > 0));
      el.querySelector('[data-bgfit]').hidden = !off;
      el.querySelector('[data-bgdel]').hidden = !img;
    }
  }
  $('#bgSlots').addEventListener('change', async e => {
    const inp = e.target.closest('[data-bgup]'); if (!inp) return;
    const k = inp.dataset.bgup, f = inp.files[0]; inp.value = ''; if (!f) return;
    const st = document.querySelector(`.bgslot[data-slot="${k}"] .st`); st.textContent = 'Uploaden…';
    try {
      const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
      const img = await PP.loadImg(data); if (!img) throw new Error('Deze afbeelding kan niet gelezen worden.');
      await PP.api('setBg', { variant: k, data });
      bgs[k] = img; fillInputs(); drawLayout(); renderAll();
    } catch (err) { st.textContent = 'Upload mislukt: ' + err.message; }
  });
  $('#bgSlots').addEventListener('click', async e => {
    const fit = e.target.closest('[data-bgfit]'), del = e.target.closest('[data-bgdel]');
    if (fit) { const img = bgs[fit.dataset.bgfit]; cfg.w = Math.round(img.naturalWidth / PP.DPI * 25.4 * 10) / 10; cfg.h = Math.round(img.naturalHeight / PP.DPI * 25.4 * 10) / 10; changed(); }
    if (del) {
      const k = del.dataset.bgdel;
      if (!confirm(`Achtergrond ${k ? k.toUpperCase() : 'reserve'} verwijderen?`)) return;
      try { await PP.api('setBg', { variant: k, data: null }); bgs[k] = null; fillInputs(); drawLayout(); renderAll(); } catch (err) { alert(err.message); }
    }
  });

  /* ---------- ledenlijst ---------- */
  /* Massaal importeren: Voornaam;Achternaam;Groep;Nationaliteit[;eigen velden…]
     Scheiden mag met ; , of een tab (plakken uit Excel). Groep moet Groep 1, 3–7 of BGL zijn (geen 2),
     nationaliteit ZOO of NWW (of leeg, dan vul je ze later in de tabel in).
     De nationaliteit bepaalt de achtergrond; intern heet dat veld 'windrichting'. */
  function parseRows(text) {
    const out = [], bad = [];
    for (const line of text.split(/\r?\n/)) {
      const parts = line.split(/\t|;|,/).map(x => x.trim()).filter((x, i, a) => x || i < a.length - 1);
      if (!parts.some(Boolean)) continue;
      let groep = '', voornaam = '', achternaam = '';
      let rest = [], wind = '';
      if (parts.length >= 2) [voornaam, achternaam, groep = '', wind = '', ...rest] = parts;
      else { const name = parts[0], sp = name.indexOf(' '); voornaam = sp < 0 ? name : name.slice(0, sp); achternaam = sp < 0 ? '' : name.slice(sp + 1); }
      if (/^(voor)?naam$/i.test(voornaam)) continue; // kopregel
      const windrichting = PP.normWind(wind), g = PP.normGroup(groep), who = `${voornaam} ${achternaam}`.trim();
      if (!g) { bad.push({ txt: `${who}: groep "${groep || '(leeg)'}" bestaat niet`, line }); continue; }
      if (wind && !windrichting) { bad.push({ txt: `${who}: nationaliteit "${wind}" is geen ZOO of NWW`, line }); continue; }
      groep = g;
      const extra = {}; own().forEach((f, i) => { if (rest[i]) extra[f.name] = rest[i]; });
      if (voornaam) out.push({ groep, voornaam, achternaam, windrichting, extra });
    }
    return { rows: out, bad };
  }
  $('#mAdd').addEventListener('click', async () => {
    const { rows, bad } = parseRows($('#mText').value);
    const badTxt = bad.length ? ` Niet toegevoegd: ${bad.map(b => b.txt).join('; ')}. Die regels staan nog in het tekstvak om te verbeteren (groepen: ${PP.GROUPS.join(', ')}).` : '';
    if (!rows.length) { $('#mMsg').textContent = (bad.length ? '' : 'Geen leden gevonden in de tekst.') + badTxt; return; }
    const noWind = rows.filter(x => !x.windrichting).length;
    const b = $('#mAdd'); b.disabled = true; $('#mMsg').textContent = 'Toevoegen…';
    try {
      const r = await PP.api('addMembers', { rows });
      $('#mMsg').textContent = `${r.added} toegevoegd` + (r.updated ? `, ${r.updated} bestaande bijgewerkt (groep/nationaliteit)` : '') + (r.skipped ? `, ${r.skipped} overgeslagen (ongewijzigd of geen voornaam).` : '.') +
        (noWind ? ` ${noWind} zonder nationaliteit: vul die in de tabel in, anders krijgen ze de reserve-achtergrond.` : '') + badTxt;
      if (r.added) $('#mText').value = bad.map(b => b.line).join('\n');
      await reload();
    } catch (e) { $('#mMsg').textContent = 'Mislukt: ' + e.message; }
    finally { b.disabled = false; }
  });

  const tableDirty = () => $$('#mBody [data-act=save]').some(b => !b.hidden);
  function renderTable() {
    const list = PP.sortMembers(members, cfg), xf = own();
    $('#mHead').innerHTML = '<tr><th>Groep</th><th>Voornaam</th><th>Achternaam</th><th>Nationaliteit</th>' + xf.map(f => `<th>${PP.esc(f.name)}</th>`).join('') + '<th>Status</th><th></th></tr>';
    $('#mBody').innerHTML = list.map(m => {
      const st = m.klaar ? '<span class="st ok">Klaar ✓</span>' : m.heeftFoto ? '<span class="st">Foto, niet klaar</span>' : '<span class="st todo">Geen foto</span>';
      const okG = PP.GROUPS.includes(m.groep);
      const gSel = `<select data-f="groep" aria-label="Groep">${okG ? '' : `<option value="${PP.esc(m.groep)}" selected>${PP.esc(m.groep || 'kies…')}</option>`}${PP.GROUPS.map(g => `<option${m.groep === g ? ' selected' : ''}>${g}</option>`).join('')}</select>${okG ? '' : ' <span class="st todo">!</span>'}`;
      return `<tr data-key="${PP.esc(m.key)}"><td>${gSel}</td><td><input data-f="voornaam" value="${PP.esc(m.voornaam)}" aria-label="Voornaam"></td>` +
        `<td><input data-f="achternaam" value="${PP.esc(m.achternaam)}" aria-label="Achternaam"></td>` +
        `<td><select data-f="windrichting" aria-label="Nationaliteit"><option value="">kies…</option>${PP.WIND.map(w => `<option${m.windrichting === w ? ' selected' : ''}>${w}</option>`).join('')}</select>${m.windrichting ? '' : ' <span class="st todo">!</span>'}</td>` +
        xf.map((f, i) => `<td><input data-x="${i}" value="${PP.esc((m.extra || {})[f.name] || '')}" aria-label="${PP.esc(f.name)}"></td>`).join('') + `<td>${st}</td>` +
        `<td><button class="btn sm" data-act="save" type="button" hidden>Opslaan</button> <button class="btn sm danger" data-act="del" type="button">Verwijder</button></td></tr>`;
    }).join('') || `<tr><td colspan="${6 + xf.length}" class="msg">Nog geen leden.</td></tr>`;
  }
  $('#mBody').addEventListener('input', e => { const tr = e.target.closest('tr'); if (tr) tr.querySelector('[data-act=save]').hidden = false; });
  $('#mBody').addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const tr = b.closest('tr'), key = tr.dataset.key, m = members.find(x => x.key === key); if (!m) return;
    b.disabled = true;
    try {
      if (b.dataset.act === 'save') {
        const v = f => tr.querySelector(`[data-f=${f}]`).value.trim();
        const extra = {}; own().forEach((f, i) => { const inp = tr.querySelector(`[data-x="${i}"]`); if (inp) extra[f.name] = inp.value.trim(); });
        await PP.api('updateMember', { key, groep: v('groep'), voornaam: v('voornaam'), achternaam: v('achternaam'), windrichting: v('windrichting'), extra });
        b.hidden = true;
      } else {
        if (!confirm(`${PP.fullName(m)} verwijderen? De foto in Drive gaat naar de prullenbak.`)) { b.disabled = false; return; }
        await PP.api('deleteMember', { key });
      }
      await reload();
    } catch (err) { alert(err.message); b.disabled = false; }
  });

  /* ---------- overzicht ---------- */
  function renderAll() {
    const list = PP.sortMembers(members, cfg), nrs = PP.numberMap(members, cfg);
    $('#all').innerHTML = list.map(m => `<div class="pc"><canvas data-key="${PP.esc(m.key)}"></canvas><span>${PP.esc(PP.fullName(m))}${m.windrichting ? ' · ' + PP.esc(m.windrichting) : ''} · <span class="${m.klaar ? 'ok' : 'todo'}">${m.klaar ? 'klaar ✓' : m.heeftFoto ? 'niet klaar' : 'geen foto'}</span></span></div>`).join('') || '<p class="msg">Nog geen leden.</p>';
    requestAnimationFrame(() => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      for (const c of $$('#all canvas')) {
        const m = members.find(x => x.key === c.dataset.key);
        c.width = Math.round((c.clientWidth || 200) * dpr); c.height = Math.round(c.width * cfg.h / cfg.w);
        const t = c._t = (c._t || 0) + 1;
        PP.loadImg(m.thumb).then(img => { if (c._t === t) PP.draw(c.getContext('2d'), c.width / cfg.w, cfg, { bgs, decos, img, m, nr: nrs.get(m.key) }); });
      }
    });
  }

  /* ---------- PDF ---------- */
  /* afdrukmaat: het ontwerp wordt geschaald naar printW (standaard ID-kaart 85,6 mm breed) */
  function printSize() {
    const pw = cfg.printW > 0 ? Math.min(cfg.printW, cfg.w) : cfg.w;
    return { pw, ph: Math.round(cfg.h * pw / cfg.w * 10) / 10 };
  }
  function sheet() {
    const M = 7, G = 6, { pw, ph } = printSize();
    const o = [['p', 210, 297], ['l', 297, 210]].map(([or, PW, PH]) => {
      const c = Math.floor((PW - 2 * M + G) / (pw + G)), r = Math.floor((PH - 2 * M + G) / (ph + G));
      return { or, PW, PH, c, r, n: c * r, G };
    }).sort((a, b) => b.n - a.n)[0];
    if (!o.n) return null;
    o.pw = pw; o.ph = ph;
    o.x0 = (o.PW - (o.c * pw + (o.c - 1) * G)) / 2; o.y0 = (o.PH - (o.r * ph + (o.r - 1) * G)) / 2;
    return o;
  }
  function renderExportInfo() {
    const s = sheet(), n = members.length, noPhoto = members.filter(m => !m.heeftFoto).length, notDone = members.filter(m => !m.klaar).length, noWind = members.filter(m => !m.windrichting).length;
    const { pw, ph } = printSize();
    $('#exInfo').textContent = `Afgedrukt op ${String(pw).replace('.', ',')} × ${String(ph).replace('.', ',')} mm. ` + (s ? `${s.n} paspoorten per A4-blad (${s.or === 'p' ? 'staand' : 'liggend'}), dus ${Math.ceil(n / s.n) || 0} bladen voor ${n} leden. ` : 'Dit formaat past niet op A4; kies één paspoort per pagina. ') +
      'Drukresolutie 300 dpi, in de volgorde van de groepen en dan op naam.' + (noPhoto ? ` ${noPhoto} leden hebben nog geen foto en krijgen een leeg kader.` : '') + (notDone ? ` ${notDone} zijn nog niet aangevinkt als klaar.` : '') + (noWind ? ` ${noWind} hebben nog geen nationaliteit en krijgen de reserve-achtergrond.` : '');
  }
  function marks(d, x, y, w, h) {
    d.setLineWidth(0.15); d.setDrawColor(0);
    const L = 3, O = 1.2;
    for (const [cx, sx] of [[x, -1], [x + w, 1]]) for (const [cy, sy] of [[y, -1], [y + h, 1]]) { d.line(cx + sx * O, cy, cx + sx * (O + L), cy); d.line(cx, cy + sy * O, cx, cy + sy * (O + L)); }
  }
  $('#exBtn').addEventListener('click', async () => {
    if (!window.jspdf) { $('#exMsg').textContent = 'De PDF-bibliotheek is niet geladen. Herlaad de pagina.'; return; }
    const nrs = PP.numberMap(members, cfg);
    let list = PP.sortMembers(members, cfg);
    if ($('#exDone').checked) list = list.filter(m => m.klaar);
    if (!list.length) { $('#exMsg').textContent = 'Er zijn geen paspoorten om te exporteren.'; return; }
    const mode = $('#exMode').value, s = sheet();
    if (mode === 'a4' && !s) { $('#exMsg').textContent = 'Dit formaat past niet op A4.'; return; }
    const btn = $('#exBtn'); btn.disabled = true;
    try {
      /* volledige foto's ophalen, drie tegelijk */
      const photos = new Map(), todo = list.filter(m => m.heeftFoto);
      let i = 0, got = 0;
      const worker = async () => {
        while (i < todo.length) {
          const m = todo[i++];
          try { const d = (await PP.api('photo', { key: m.key })).data; photos.set(m.key, await PP.loadImg(d)); } catch { photos.set(m.key, await PP.loadImg(m.thumb)); }
          $('#exMsg').textContent = `Foto's ophalen: ${++got} van ${todo.length}…`;
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      await PP.fontsReady(cfg);
      const { jsPDF } = window.jspdf, ori = cfg.w > cfg.h ? 'l' : 'p', { pw, ph } = printSize();
      const d = mode === 'single' ? new jsPDF({ unit: 'mm', format: [pw, ph], orientation: ori }) : new jsPDF({ unit: 'mm', format: 'a4', orientation: s.or });
      const cv = document.createElement('canvas');
      cv.width = Math.round(pw / 25.4 * PP.DPI); cv.height = Math.round(ph / 25.4 * PP.DPI);
      const sc = cv.width / cfg.w, ctx = cv.getContext('2d');
      for (let k = 0; k < list.length; k++) {
        const m = list[k];
        PP.draw(ctx, sc, cfg, { bgs, decos, img: photos.get(m.key) || null, m, nr: nrs.get(m.key), mode: 'print' });
        const url = cv.toDataURL('image/jpeg', 0.92);
        if (mode === 'single') { if (k) d.addPage([pw, ph], ori); d.addImage(url, 'JPEG', 0, 0, pw, ph); }
        else {
          const slot = k % s.n; if (k && !slot) d.addPage('a4', s.or);
          const x = s.x0 + (slot % s.c) * (pw + s.G), y = s.y0 + Math.floor(slot / s.c) * (ph + s.G);
          d.addImage(url, 'JPEG', x, y, pw, ph); marks(d, x, y, pw, ph);
        }
        $('#exMsg').textContent = `Paspoort ${k + 1} van ${list.length} tekenen…`;
        await new Promise(r => setTimeout(r));
      }
      d.save('paspoorten-plus13.pdf');
      $('#exMsg').textContent = `Klaar: ${list.length} paspoorten in paspoorten-plus13.pdf.`;
    } catch (e) { $('#exMsg').textContent = 'Export mislukt: ' + e.message; }
    finally { btn.disabled = false; }
  });

  /* ---------- start ---------- */
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { drawLayout(); renderAll(); }, 150); });
  PP.boot('admin').then(start).catch(e => { $('#saved').textContent = 'Laden mislukt: ' + e.message; });
  setInterval(async () => { if (document.hidden || drag || tableDirty()) return; try { setMembers((await PP.api('list')).members || []); renderAll(); } catch { } }, 60000);
})();
