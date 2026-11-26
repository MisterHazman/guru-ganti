/* Browser-only backend for GitHub Pages / iPhone / Tablet PWA.
 * Zero school data is bundled here; all schedules, groups, and rules live privately in localStorage
 * after importing a guruganti-sync-*.json file exported from the PC app.
 */
(function (global) {
  const HARI = ["ISNIN", "SELASA", "RABU", "KHAMIS", "JUMAAT"];
  const BULAN = ["JANUARI", "FEBRUARI", "MAC", "APRIL", "MEI", "JUN", "JULAI", "OGOS", "SEPTEMBER", "OKTOBER", "NOVEMBER", "DISEMBER"];
  const KEY = "guruganti_web_v1";
  const EMPTY_RULES = { no_sub: [], grp: {}, extra: {}, hard_max: {}, no_straight: [], banned: {}, maxload: 8, prio: 200 };

  function norm(v) { return String(v ?? "").replace(/\s+/g, "").toUpperCase(); }

  // 1:1 port of relief.py (parity-tested against golden_relief.json)
  function assignRelief(teachers, rules) {
    const R = Object.assign({}, EMPTY_RULES, rules || {});
    const NO_SUB = new Set(R.no_sub || []);
    const GRP = R.grp || {};
    const EXTRA = R.extra || {};
    const HARD_MAX = R.hard_max || {};
    const NO_STRAIGHT = new Set(R.no_straight || []);
    const BANNED = {};
    for (const [k, v] of Object.entries(R.banned || {})) BANNED[k] = new Set(v);
    const MAXLOAD = R.maxload ?? 8;
    const PRIO = R.prio ?? 200;

    const nc = Math.max(0, ...teachers.map(t => (t.cells || []).length));
    const V = teachers.map(t => {
      const a = (t.cells || []).slice();
      while (a.length < nc) a.push("");
      return a;
    });
    const T = teachers.map((t, i) => ({
      i, name: t.name.trim().toUpperCase(), absent: !!t.absent, bert: !!t.bert,
      base: V[i].filter(x => x).length, sub: [],
    }));
    const st = { cap: 2, bert: false };

    const busy = (i, c) => V[i][c] !== "";
    const runOk = (i, c) => {
      let l = 0, r = 0;
      for (let k = c - 1; k >= 0 && busy(i, k); k--) l++;
      for (let k = c + 1; k < nc && busy(i, k); k++) r++;
      return l + r + 1 <= 3;
    };
    const sameCls = (t, c) => {
      const x = norm(V[t.i][c]);
      let p = 0;
      for (const d of [1, 2]) {
        for (const k of [c - d, c + d]) {
          if (k >= 0 && k < nc && norm(V[t.i][k]) === x) p = Math.max(p, d === 1 ? 2 : 1);
        }
      }
      return p;
    };

    const need = [], skipped = [];
    for (let c = 0; c < nc; c++) {
      const groups = new Map();
      for (const t of T) {
        const v = V[t.i][c];
        if (t.name && v && !/^PP/i.test(v)) {
          const k = norm(v);
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push(t);
        }
      }
      for (const g of groups.values()) {
        const ab = g.filter(t => t.absent);
        if (!ab.length) continue;
        const present = g.filter(t => !t.absent);
        if (present.length) {
          const pNames = present.map(p => p.name).join(", ");
          for (const t of ab) skipped.push(`P${c + 1} ${V[t.i][c]} ${t.name} (ada: ${pNames})`);
          continue;
        }
        need.push({
          c, owners: ab.map(t => t.i), cls: V[ab[0].i][c],
          abs: ab.map(t => t.name).join(" / "), abs_list: ab.map(t => t.name),
          sub: null, fixed: false,
        });
      }
    }

    const put = (s, n) => { V[s.i][n.c] = n.cls; s.sub.push(n.c); n.sub = s; };
    const unput = n => { const s = n.sub; V[s.i][n.c] = ""; const idx = s.sub.indexOf(n.c); if (idx >= 0) s.sub.splice(idx, 1); n.sub = null; };
    const cap = t => Math.min(HARD_MAX[t.name] ?? 99, t.bert ? 3 : st.cap + (EXTRA[t.name] || 0));
    const ok = (t, n) => {
      const c = n.c, i = t.i, nm = t.name;
      return Boolean(nm) && !t.absent && !NO_SUB.has(nm) && (!t.bert || st.bert)
        && t.sub.length < cap(t) && !busy(i, c) && !(BANNED[nm] && BANNED[nm].has(c + 1))
        && runOk(i, c)
        && !(NO_STRAIGHT.has(nm) && ((c > 0 && busy(i, c - 1)) || (c < nc - 1 && busy(i, c + 1))));
    };
    const tcost = t => {
      const r = t.sub.length;
      if (!r || t.name === "SALMAH") return 0;
      const e = Math.max(0, r - (EXTRA[t.name] || 0));
      let cost = e * e * 1000;
      for (let k = 1; k <= r; k++) {
        const tot = t.base + k;
        cost += tot * tot * 2 + (tot > MAXLOAD ? 6000 : 0);
      }
      cost -= r * (3 - (t.name in GRP ? GRP[t.name] : 3)) * PRIO;
      if (t.bert) cost += r * 20000;
      for (const sc of t.sub) {
        const p = sameCls(t, sc);
        cost += p === 2 ? 400 : p === 1 ? 60 : 0;
      }
      const s = t.sub.slice().sort((a, b) => a - b);
      for (let k = 1; k < s.length; k++) {
        const d = s[k] - s[k - 1];
        cost += d === 1 ? 40 : d === 2 ? 20 : 0;
      }
      return cost;
    };

    const sal = T.find(t => t.name === "SALMAH");
    let sal_for = null;
    if (sal && !sal.absent) {
      const byAbs = new Map();
      for (const n of need) {
        for (const a of n.abs_list) {
          if (!byAbs.has(a)) byAbs.set(a, []);
          byAbs.get(a).push(n);
        }
      }
      const opts = [...byAbs.entries()].filter(([, l]) => l.length >= 4 && l.length <= 6).sort((a, b) => b[1].length - a[1].length);
      for (const [a, lst] of opts) {
        if (lst.some(n => busy(sal.i, n.c))) continue;
        const save = V[sal.i].slice();
        for (const n of lst) V[sal.i][n.c] = n.cls;
        const good = lst.every(n => runOk(sal.i, n.c));
        V[sal.i] = save;
        if (good) {
          sal_for = a;
          for (const n of lst) { put(sal, n); n.fixed = true; }
          break;
        }
      }
    }

    const free = need.filter(n => !n.fixed);
    const greedy = () => {
      for (const n of free.filter(x => !x.sub)) {
        let best = null, bc = 1e9;
        for (const t of T) {
          if (!ok(t, n)) continue;
          const b = tcost(t);
          put(t, n);
          const d = tcost(t) - b;
          unput(n);
          if (d < bc) { bc = d; best = t; }
        }
        if (best) put(best, n);
      }
    };
    const improve = () => {
      let improved = true, it = 0;
      while (improved && it < 40) {
        improved = false; it++;
        for (const n of free) {
          if (!n.sub) continue;
          const cur = n.sub, c0 = tcost(cur);
          unput(n);
          const c0b = tcost(cur);
          let best = cur, bd = 0;
          for (const t of T) {
            if (t === cur || !ok(t, n)) continue;
            const b = tcost(t);
            put(t, n);
            const d = (tcost(t) - b) - (c0 - c0b);
            unput(n);
            if (d < bd - 0.001) { bd = d; best = t; }
          }
          put(best, n);
          if (best !== cur) improved = true;
        }
        for (let a = 0; a < free.length; a++) {
          for (let b = a + 1; b < free.length; b++) {
            const x = free[a], y = free[b];
            if (!x.sub || !y.sub || x.sub === y.sub) continue;
            const tx = x.sub, ty = y.sub, before = tcost(tx) + tcost(ty);
            unput(x); unput(y);
            if (ok(ty, x)) {
              put(ty, x);
              if (ok(tx, y)) {
                put(tx, y);
                if (tcost(tx) + tcost(ty) < before - 0.001) { improved = true; continue; }
                unput(y);
              }
              unput(x);
            }
            put(tx, x); put(ty, y);
          }
        }
      }
    };

    greedy(); improve();
    let stage = "cap2";
    if (free.some(n => !n.sub)) { st.cap = 3; stage = "cap3"; greedy(); improve(); }
    if (free.some(n => !n.sub)) { st.bert = true; stage = "bertugas"; greedy(); improve(); }

    need.sort((a, b) => a.c - b.c);
    const rows = need.map(n => ({
      period: n.c + 1, cls: n.cls, absent: n.abs_list,
      sub: n.sub ? n.sub.name : null, sub_bert: Boolean(n.sub && n.sub.bert),
    }));
    const load = {};
    for (const t of T) if (t.sub.length) load[t.name] = [t.sub.length, t.base + t.sub.length];
    return {
      rows, stage, sal_for, skipped, load,
      unused: T.filter(t => t.name && !t.absent && !NO_SUB.has(t.name) && !t.bert && !t.sub.length).map(t => `${t.name}(${t.base})`),
      over: T.filter(t => t.sub.length && t.name !== "SALMAH" && t.base + t.sub.length > MAXLOAD).map(t => t.name),
    };
  }

  // Date helpers (local calendar date, no UTC off-by-one)
  const pad2 = n => String(n).padStart(2, "0");
  const toIso = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const fromIso = iso => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
  const weekday = d => (d.getDay() + 6) % 7; // 0=Mon..6=Sun
  const monday = d => { const x = new Date(d); x.setDate(x.getDate() - weekday(x)); return x; };
  const nextSchoolDay = d => {
    const x = new Date(d); x.setDate(x.getDate() + 1);
    while (weekday(x) > 4) x.setDate(x.getDate() + 1);
    return x;
  };
  const tarikh = d => `${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`;
  const plus30 = t => { const [h, m] = t.split(".").map(Number); const x = h * 60 + m + 30; return `${Math.floor(x / 60)}.${pad2(x % 60)}`; };

  function loadStore() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {
      school: "GURU GANTI",
      rules: Object.assign({}, EMPTY_RULES),
      data: { teachers: [], starts: {}, source: "", kumpulan: { "1": [], "2": [], "3": [], "4": [] }, bert: null, theme: null },
      draft: null,
    };
  }
  function saveStore(s) {
    try { global.localStorage && global.localStorage.setItem(KEY, JSON.stringify(s)); } catch (_) {}
  }

  function groupFor(data, d) {
    const b = data.bert;
    const keys = Object.keys(data.kumpulan || {});
    if (!b || !keys.length) return null;
    const weeks = Math.round((monday(d) - fromIso(b.monday)) / 86400000 / 7);
    const n = keys.length;
    return String((((Number(b.group) - 1 + weeks) % n) + n) % n + 1);
  }

  function nPeriods(data) {
    return Math.max(0, ...Object.keys((data && data.starts) || {}).map(Number)) || 15;
  }

  async function shareOrDownload(blob, filename, mime) {
    try {
      const file = new File([blob], filename, { type: mime });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return;
      }
    } catch (ex) {
      if (ex && ex.name === "AbortError") return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async function buildPdf(starts, slots, hari, tarikhStr, school) {
    if (!global.jspdf || !global.jspdf.jsPDF) {
      return { error: "Pustaka PDF (jsPDF) belum dimuatkan. Semak sambungan internet dan muat semula halaman." };
    }
    const { jsPDF } = global.jspdf;
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const startsNum = {};
    for (const [k, v] of Object.entries(starts || {})) startsNum[Number(k)] = v;
    const last = Math.max(0, ...Object.keys(startsNum).map(Number));
    const masa = (a, z) => {
      const end = startsNum[z + 1] || (startsNum[last] ? plus30(startsNum[last]) : "");
      return `${startsNum[a] || ""} - ${end}`;
    };

    const merged = [];
    for (const [teacher, L, cls, sub] of slots) {
      const p = merged[merged.length - 1];
      if (p && p[0] === teacher && p[2] + 1 === L && p[3] === cls && p[4] === sub) p[2] = L;
      else merged.push([teacher, L, L, cls, sub]);
    }

    const groups = new Map(), replacers = new Map();
    for (const m of merged) {
      if (!groups.has(m[0])) groups.set(m[0], []);
      groups.get(m[0]).push(m);
      if (m[4]) {
        if (!replacers.has(m[4])) replacers.set(m[4], []);
        replacers.get(m[4]).push(m);
      }
    }

    const DARK = [31, 58, 95], ACCENT = [238, 242, 248], LINE = [167, 180, 198];
    const W = 210, M = 16;
    let y = 14;

    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(74, 90, 112);
    doc.text(school || "GURU GANTI", W / 2, y, { align: "center" });
    y += 7;
    doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.setTextColor(...DARK);
    doc.text("PENGUMUMAN GURU GANTI", W / 2, y, { align: "center" });
    y += 5;
    doc.setFillColor(...DARK);
    doc.rect(M, y, W - 2 * M, 9, "F");
    doc.setFontSize(13); doc.setTextColor(255, 255, 255);
    doc.text(`${hari}, ${tarikhStr}`, W / 2, y + 6.3, { align: "center" });
    y += 14;
    const covered = slots.filter(s => s[3]).length;
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(51, 51, 51);
    doc.text(`Guru tidak hadir: ${groups.size}   |   Waktu diganti: ${covered}   |   Guru ganti: ${replacers.size}`, M, y);
    y += 4;

    // Table 1: by absent teacher
    const body1 = [];
    let gi = 0;
    for (const [teacher, ms] of groups.entries()) {
      gi++;
      const fill = gi % 2 === 0 ? ACCENT : [255, 255, 255];
      ms.forEach(([, a, z, kelas, ganti], idx) => {
        const row = [];
        if (idx === 0) {
          row.push({ content: String(gi), rowSpan: ms.length, styles: { fillColor: fill } });
          row.push({ content: teacher, rowSpan: ms.length, styles: { fontStyle: "bold", fillColor: fill } });
        }
        row.push({ content: a === z ? String(a) : `${a} - ${z}`, styles: { fillColor: fill } });
        row.push({ content: masa(a, z), styles: { fillColor: fill } });
        row.push({ content: kelas, styles: { fillColor: fill } });
        row.push({
          content: ganti || "BELUM DITETAPKAN",
          styles: { fontStyle: "bold", fillColor: fill, textColor: ganti ? [22, 32, 46] : [180, 35, 24] },
        });
        body1.push(row);
      });
    }

    doc.autoTable({
      startY: y,
      margin: { left: M, right: M, bottom: 18 },
      head: [["BIL", "GURU TIDAK HADIR", "WAKTU", "MASA", "KELAS", "GURU GANTI"]],
      body: body1,
      theme: "grid",
      styles: { font: "helvetica", fontSize: 9.5, halign: "center", valign: "middle", lineColor: LINE, lineWidth: 0.2, cellPadding: 2 },
      headStyles: { fillColor: DARK, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8.8 },
      columnStyles: { 0: { cellWidth: 10.7 }, 1: { cellWidth: 44.5 }, 2: { cellWidth: 17.8 }, 3: { cellWidth: 35.6 }, 4: { cellWidth: 21.4 }, 5: { cellWidth: 48 } },
    });

    y = doc.lastAutoTable.finalY + 6;
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(51, 51, 51);
    const noteLines = doc.splitTextToSize(
      "Guru ganti diminta masuk ke kelas tepat pada masanya dan memastikan murid melaksanakan aktiviti yang ditetapkan. Kerjasama semua guru amat dihargai. Terima kasih.",
      W - 2 * M
    );
    doc.text(noteLines, M, y);
    y += noteLines.length * 4.5 + 6;

    if (y > 235) { doc.addPage(); y = 16; }
    doc.setFont("helvetica", "bold"); doc.setFontSize(11.5); doc.setTextColor(...DARK);
    doc.text("RINGKASAN MENGIKUT GURU GANTI", M, y);
    y += 4;

    const sortedRep = [...replacers.entries()].sort((a, b) => Math.min(...a[1].map(m => m[1])) - Math.min(...b[1].map(m => m[1])));
    const body2 = sortedRep.map(([name, ms], idx) => {
      const ordered = ms.slice().sort((a, b) => a[1] - b[1]);
      const tasks = ordered.map(([t, a, z, k]) => `${masa(a, z)}   ${k}   (ganti ${t})`).join("\n");
      const count = ordered.reduce((acc, [, a, z]) => acc + (z - a + 1), 0);
      return [String(idx + 1), { content: name, styles: { fontStyle: "bold" } }, { content: tasks, styles: { halign: "left" } }, String(count)];
    });

    doc.autoTable({
      startY: y,
      margin: { left: M, right: M, bottom: 18 },
      head: [["BIL", "GURU GANTI", "TUGASAN GANTI (MASA / KELAS / GANTI)", "JUM."]],
      body: body2,
      theme: "grid",
      styles: { font: "helvetica", fontSize: 9, halign: "center", valign: "middle", lineColor: LINE, lineWidth: 0.2, cellPadding: 2 },
      headStyles: { fillColor: DARK, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8.8 },
      alternateRowStyles: { fillColor: ACCENT },
      columnStyles: { 0: { cellWidth: 10.7 }, 1: { cellWidth: 44.5 }, 2: { cellWidth: 105 }, 3: { cellWidth: 17.8 } },
    });

    const pages = doc.internal.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
      doc.setPage(p);
      doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(119, 119, 119);
      doc.text(`Pengumuman Guru Ganti  |  ${hari}, ${tarikhStr}`, M, 286);
      doc.text(`Halaman ${p}`, W - M, 286, { align: "right" });
    }

    const filename = `PENGUMUMAN GURU GANTI ${hari} ${tarikhStr}.pdf`;
    const blob = doc.output("blob");
    await shareOrDownload(blob, filename, "application/pdf");
    return { path: filename };
  }

  let store = loadStore();

  const webApi = {
    isWeb: true,
    state() {
      const d = store.data, today = new Date(), mon = monday(today), fri = new Date(mon);
      fri.setDate(fri.getDate() + 4);
      const b = d.bert || {};
      const monIso = toIso(mon);
      return {
        teachers: d.teachers, starts: d.starts, source: d.source, kumpulan: d.kumpulan,
        theme: d.theme, hari: HARI, school: store.school, default_date: toIso(nextSchoolDay(today)),
        week: { monday: monIso, friday: toIso(fri), group: groupFor(d, today), confirmed: b.confirmed === monIso },
        rules: store.rules, draft: store.draft, is_web: true,
      };
    },
    day_info(dateIso) {
      const d = fromIso(dateIso), wd = weekday(d), g = groupFor(store.data, d);
      return { hari: wd < 5 ? HARI[wd] : null, tarikh: tarikh(d), group: g, bert: g ? (store.data.kumpulan[g] || []) : [] };
    },
    set_theme(t) { if (t === "light" || t === "dark") { store.data.theme = t; saveStore(store); } },
    set_fullscreen() { return false; },
    save_draft(draft) { store.draft = draft || null; saveStore(store); },
    set_group(g) {
      const mon = toIso(monday(new Date()));
      store.data.bert = { group: String(g), monday: mon, confirmed: mon };
      saveStore(store);
      return webApi.state();
    },
    save_groups(kumpulan) {
      const clean = {};
      for (const [g, names] of Object.entries(kumpulan)) clean[g] = names.map(x => x.trim().toUpperCase()).filter(Boolean);
      store.data.kumpulan = clean;
      saveStore(store);
      const known = new Set(store.data.teachers.map(t => t.short));
      const unknown = [...new Set(Object.values(clean).flat().filter(x => known.size && !known.has(x)))].sort();
      return { state: webApi.state(), unknown };
    },
    prune_groups() {
      const known = new Set(store.data.teachers.map(t => t.short));
      if (known.size) {
        for (const g of Object.keys(store.data.kumpulan)) store.data.kumpulan[g] = store.data.kumpulan[g].filter(n => known.has(n));
        saveStore(store);
      }
      return webApi.state();
    },
    upload_pdf() {
      return { error: "Muat naik PDF jadual dilakukan di aplikasi PC, kemudian gunakan Eksport Sync → Import Sync untuk bawa ke telefon." };
    },
    rename(i, short) {
      short = (short || "").trim().toUpperCase();
      const ts = store.data.teachers;
      if (!short) return { error: "Nama pendek tidak boleh kosong." };
      if (ts.some((t, k) => k !== i && t.short === short)) return { error: `Nama ${short} sudah digunakan oleh guru lain.` };
      const old = ts[i].short;
      for (const g of Object.keys(store.data.kumpulan)) store.data.kumpulan[g] = store.data.kumpulan[g].map(n => n === old ? short : n);
      ts[i].short = short;
      saveStore(store);
      return { state: webApi.state() };
    },
    add_teacher(short) {
      short = (short || "").trim().toUpperCase();
      if (!short) return { error: "Nama pendek tidak boleh kosong." };
      if (store.data.teachers.some(t => t.short === short)) return { error: `${short} sudah ada dalam senarai.` };
      const n = nPeriods(store.data), days = {};
      for (const h of HARI) days[h] = Array(n).fill("");
      store.data.teachers.push({ full: short, short, manual: true, days });
      saveStore(store);
      return { state: webApi.state() };
    },
    remove_teacher(i) {
      const t = store.data.teachers[i];
      if (!t || !t.manual) return { error: "Hanya guru tambahan boleh dibuang." };
      const short = t.short;
      store.data.teachers.splice(i, 1);
      for (const g of Object.keys(store.data.kumpulan)) store.data.kumpulan[g] = store.data.kumpulan[g].filter(n => n !== short);
      saveStore(store);
      return { state: webApi.state() };
    },
    assign(dateIso, absent) {
      const info = webApi.day_info(dateIso), hari = info.hari;
      const absSet = new Set(absent), bertSet = new Set(info.bert), ts = store.data.teachers;
      const r = assignRelief(ts.map(t => ({ name: t.short, cells: t.days[hari] || [], absent: absSet.has(t.short), bert: bertSet.has(t.short) })), store.rules);
      const cells = {};
      for (const t of ts) cells[t.short] = t.days[hari] || [];
      return Object.assign(r, { hari, tarikh: info.tarikh, bert: [...bertSet].sort(), cells });
    },
    async make_pdf(dateIso, absent, rows) {
      const d = fromIso(dateIso), hari = HARI[weekday(d)], absSet = new Set(absent);
      const slots = [];
      for (const t of store.data.teachers) {
        if (!absSet.has(t.short)) continue;
        for (const x of rows) if (x.absent.includes(t.short)) slots.push([t.short, x.period, x.cls, x.sub || null]);
      }
      if (!slots.length) return { error: "Tiada kelas perlu diganti untuk guru yang dipilih." };
      return buildPdf(store.data.starts, slots, hari, tarikh(d), store.school);
    },
    async export_sync(draft) {
      const payload = {
        version: 1,
        exported_at: new Date().toISOString().slice(0, 19),
        school: store.school,
        data: store.data,
        rules: store.rules,
        draft: draft || null,
      };
      const filename = `guruganti-sync-${toIso(new Date())}.json`;
      const blob = new Blob([JSON.stringify(payload, null, 1)], { type: "application/json" });
      await shareOrDownload(blob, filename, "application/json");
      return { path: filename };
    },
    import_sync() {
      return new Promise(resolve => {
        const inp = document.createElement("input");
        inp.type = "file"; inp.accept = ".json,application/json";
        inp.onchange = async () => {
          const f = inp.files && inp.files[0];
          if (!f) return resolve(null);
          try {
            const payload = JSON.parse(await f.text());
            const data = payload && payload.data && typeof payload.data === "object" ? payload.data : payload;
            if (!Array.isArray(data.teachers) || !data.kumpulan || typeof data.kumpulan !== "object") {
              return resolve({ error: "Format fail sync tidak sah." });
            }
            store = {
              school: (payload && payload.school) || store.school || "GURU GANTI",
              rules: Object.assign({}, EMPTY_RULES, (payload && payload.rules) || store.rules),
              data: Object.assign({ teachers: [], starts: {}, source: "", kumpulan: {}, bert: null, theme: store.data.theme }, data),
              draft: (payload && payload.draft) || null,
            };
            saveStore(store);
            resolve({ state: webApi.state(), draft: store.draft });
          } catch (ex) {
            resolve({ error: `Fail sync tidak dapat dibaca: ${ex.message || ex}` });
          }
        };
        inp.click();
      });
    },
  };

  global.GuruGantiWeb = { assignRelief, webApi };
})(typeof window !== "undefined" ? window : globalThis);
