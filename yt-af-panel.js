// yt-af-panel.js — isolated world youtube.com.
// Panel daftar semua format (itag + codec + ukuran + track), kirim URL ke IDM via background.
(() => {
  if (window.__idmAFPanel) return;
  window.__idmAFPanel = true;
  const TAG = "__idmAF__";
  const post = (type, extra) => window.postMessage(Object.assign({ [TAG]: 1, type }, extra || {}), location.origin);

  let data = null, isOpen = false, host = null, root = null, toastTimer = 0;
  const sel = {};        // itag -> sumber/client terpilih
  const testState = {};  // itag -> {ok, status}
  const waiters = new Map();

  function request(type, extra, ms) {
    return new Promise(resolve => {
      const key = type + ":" + (extra.itag || "") + ":" + (extra.client || "");
      const timer = setTimeout(() => { waiters.delete(key); resolve(null); }, ms || 10000);
      waiters.set(key, v => { clearTimeout(timer); resolve(v); });
      post(type, extra);
    });
  }

  window.addEventListener("message", ev => {
    if (ev.origin !== location.origin || !ev.data || ev.data[TAG] !== 1) return;
    const d = ev.data;
    if (d.type === "data") {
      try { data = d.data ? JSON.parse(d.data) : null; } catch (e) { data = null; }
      render();
    } else if (d.type === "resolved" || d.type === "tested") {
      const key = (d.type === "resolved" ? "resolve" : "test") + ":" + (d.itag || "") + ":" + (d.client || "");
      const w = waiters.get(key);
      if (w) { waiters.delete(key); w(d); }
      if (d.type === "tested") { testState[d.itag] = d; paintDot(d.itag); }
    }
  });

  // ---- format helper ----
  const FRIENDLY = c => {
    if (!c) return "?";
    if (c.indexOf("avc1") === 0) return "H.264";
    if (c.indexOf("vp9") === 0 || c.indexOf("vp09") === 0) return "VP9";
    if (c.indexOf("av01") === 0) return "AV1";
    if (c.indexOf("mp4a") === 0) return "AAC";
    if (c === "opus") return "Opus";
    if (c.indexOf("ac-3") === 0) return "AC-3";
    if (c.indexOf("ec-3") === 0) return "E-AC-3";
    return c;
  };
  const size = b => !b ? "?" : b >= 1073741824 ? (b / 1073741824).toFixed(2) + " GB" : (b / 1048576).toFixed(1) + " MB";
  const br = b => !b ? "?" : Math.round(b / 1000) + "k";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const sanitize = s => (s || "video").replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").trim().slice(0, 140);
  const fmtDur = s => {
    s = s || 0;
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), d = s % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(d).padStart(2, "0");
  };
  const quality = f => f.kind === "audio"
    ? br(f.averageBitrate || f.bitrate) + (f.sampleRate ? " · " + Math.round(f.sampleRate / 1000) + "kHz" : "")
    : (f.quality || (f.height ? f.height + "p" : "?")) + (f.fps && f.fps > 30 ? f.fps : "");
  const codecText = f => {
    const cs = [];
    if (f.vcodec) cs.push(FRIENDLY(f.vcodec));
    if (f.acodec) cs.push(FRIENDLY(f.acodec));
    return cs.join(" + ") || "?";
  };
  const extOf = f => f.container === "mp4" && f.kind === "audio" ? "m4a" : (f.container || "mp4");
  function fileName(f) {
    const q = f.kind === "audio" ? br(f.averageBitrate || f.bitrate)
      : (f.height ? f.height + "p" + (f.fps && f.fps > 30 ? f.fps : "") : (f.quality || ""));
    return sanitize(data.title) + " [" + f.itag + " " + q + " " + codecText(f).replace(/ \+ /g, "+") + "]." + extOf(f);
  }
  function variantOf(f) {
    const c = sel[f.itag];
    return f.variants.find(v => v.client === c && v.url) || f.variants.find(v => v.url && !v.cipher) || f.variants[0];
  }
  const appendTitle = (u, name) => u + (u.indexOf("?") < 0 ? "?" : "&") + "title=" + encodeURIComponent(name);

  // ---- UI (shadow DOM biar CSS YouTube nggak ikut campur) ----
  const CSS = `
*{box-sizing:border-box;font-family:system-ui,'Segoe UI',Roboto,sans-serif}
#tog{position:fixed;right:16px;bottom:16px;z-index:2147483647;background:#c00;color:#fff;border:0;border-radius:20px;padding:8px 14px;font-size:13px;font-weight:600;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.5)}
#panel{position:fixed;right:16px;bottom:56px;z-index:2147483647;width:min(940px,96vw);max-height:78vh;display:flex;flex-direction:column;background:#181818;color:#eee;border:1px solid #333;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.6);font-size:12px}
header{padding:10px 12px;border-bottom:1px solid #333}
.ttl{font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sub{color:#9a9a9a;margin:3px 0 8px}
.bar{display:flex;gap:6px;flex-wrap:wrap}
button{background:#2a2a2a;color:#eee;border:1px solid #444;border-radius:6px;padding:4px 8px;font-size:12px;cursor:pointer}
button:hover{background:#3a3a3a}
.tbl{overflow:auto;padding:0 12px}
h3{margin:12px 0 6px;font-size:12px;color:#ff6b6b}
h3 span{color:#888;font-weight:400}
table{width:100%;border-collapse:collapse}
th,td{padding:4px 6px;text-align:left;border-bottom:1px solid #262626;vertical-align:top}
th{color:#9a9a9a;font-weight:600;position:sticky;top:0;background:#181818}
.mono{font-family:Consolas,monospace}
.dim{color:#8a8a8a;font-size:10px}
select{background:#222;color:#eee;border:1px solid #444;border-radius:4px;font-size:11px;max-width:120px}
.act{white-space:nowrap}
.act button{margin-right:3px}
.dot{border:0;background:none;font-size:13px;padding:0 2px}
footer{padding:8px 12px;border-top:1px solid #333;color:#8a8a8a;font-size:10px;line-height:1.5}
#toast{position:fixed;top:70px;right:16px;z-index:2147483647;background:#0a7d32;color:#fff;padding:8px 12px;border-radius:8px;font-size:12px;max-width:420px;box-shadow:0 4px 16px rgba(0,0,0,.5)}
#toast.err{background:#b3261e}`;

  function ensureHost() {
    if (host) return;
    host = document.createElement("div");
    host.id = "idm-af-host";
    root = host.attachShadow({ mode: "open" });
    root.innerHTML = '<style>' + CSS + '</style><button id="tog" hidden></button><section id="panel" hidden></section><div id="toast" hidden></div>';
    document.documentElement.appendChild(host);
    root.getElementById("tog").addEventListener("click", () => { isOpen = !isOpen; render(); });
    root.addEventListener("click", onClick);
    root.addEventListener("change", onChange);
  }

  function render() {
    ensureHost();
    const tog = root.getElementById("tog"), panel = root.getElementById("panel");
    if (!data || !data.formats || !data.formats.length) { tog.hidden = true; panel.hidden = true; return; }
    tog.hidden = false;
    tog.textContent = "🎬 " + data.formats.length + " format";
    panel.hidden = !isOpen;
    if (!isOpen) return;
    const groups = [["muxed", "▶ Video + Audio (progressive)"], ["video", "🎞 Video only"], ["audio", "🎵 Audio only"]];
    let html = '<header><div class="ttl">' + esc(data.title || data.videoId) + '</div>' +
      '<div class="sub">' + esc(data.author || "") + " · " + esc(data.videoId) + " · " + fmtDur(data.durationS) +
      " · client: " + esc((data.clients || []).join(", ")) +
      " · solver sig " + (data.solver && data.solver.sig ? "✔" : "✘") + " / n " + (data.solver && data.solver.n ? "✔" : "✘") + '</div>' +
      '<div class="bar"><button data-act="refresh">🔄 Refresh</button>' +
      '<button data-act="more">➕ Client (android/ios/mweb)</button>' +
      '<button data-act="testall">🧪 Test semua</button>' +
      '<button data-act="close">✕ Tutup</button></div></header><div class="tbl">';
    for (const g of groups) {
      const rows = data.formats.filter(f => f.kind === g[0]);
      if (!rows.length) continue;
      html += '<h3>' + g[1] + ' <span>(' + rows.length + ')</span></h3><table><thead><tr>' +
        '<th>itag</th><th>kualitas</th><th>codec</th><th>kontainer</th><th>ukuran</th><th>bitrate</th><th>track</th><th>sumber</th><th>tes</th><th>aksi</th>' +
        '</tr></thead><tbody>';
      for (const f of rows) html += rowHtml(f);
      html += '</tbody></table>';
    }
    html += '</div><footer>⬇ IDM = kirim ke aplikasi IDM (nama file sudah berisi itag + codec). URL terikat IP/sesi kamu; kalau 403 klik 🔄 atau ganti sumber. 🔒 = signature belum kepecahkan · 🐌 = n-param belum di-transform (lambat). Sumber "player" = URL asli yang sedang diputar (paling stabil, full speed).</footer>';
    panel.innerHTML = html;
    for (const itag of Object.keys(testState)) paintDot(itag);
  }

  function rowHtml(f) {
    const v = variantOf(f);
    const opts = f.variants.map(x =>
      '<option value="' + esc(x.client) + '"' + (v && x.client === v.client ? " selected" : "") + (x.url ? "" : " disabled") + '>' +
      esc(x.client) + (x.url ? (x.cipher ? " 🔒" : x.throttled ? " 🐌" : "") : " (no url)") + '</option>').join("");
    const track = f.track ? esc(f.track) + (f.isDefault ? " ★" : "") : (f.lang ? esc(f.lang) : "—");
    const st = testState[f.itag];
    const dot = !st ? "⚪" : st.status === -1 ? "🟡" : st.ok ? "🟢" : "🔴";
    return '<tr>' +
      '<td class="mono">' + f.itag + '</td>' +
      '<td>' + esc(quality(f)) + (f.kind !== "audio" && f.width ? '<div class="dim">' + f.width + "×" + f.height + (f.fps ? " @" + f.fps + "fps" : "") + '</div>' : "") + '</td>' +
      '<td>' + esc(codecText(f)) + '<div class="dim mono">' + esc(f.codecs || "?") + '</div></td>' +
      '<td>' + esc(f.container || "?") + '</td>' +
      '<td>' + size(f.clen) + '</td>' +
      '<td>' + br(f.bitrate) + '</td>' +
      '<td>' + track + '</td>' +
      '<td><select data-itag="' + f.itag + '">' + opts + '</select></td>' +
      '<td><button class="dot" data-act="test" data-itag="' + f.itag + '" title="tes URL (range 0-0)">' + dot + '</button></td>' +
      '<td class="act">' +
      '<button data-act="idm" data-itag="' + f.itag + '" title="Kirim ke IDM">⬇ IDM</button>' +
      '<button data-act="copy" data-itag="' + f.itag + '" title="Salin URL">⧉</button>' +
      '<button data-act="open" data-itag="' + f.itag + '" title="Buka di tab baru (fallback)">↗</button>' +
      '</td></tr>';
  }

  function paintDot(itag) {
    const b = root && root.querySelector('button[data-act="test"][data-itag="' + itag + '"]');
    if (!b) return;
    const st = testState[itag];
    b.textContent = !st ? "⚪" : st.status === -1 ? "🟡" : st.ok ? "🟢" : "🔴";
    b.title = st && st.status > 0 ? "HTTP " + st.status : "tes URL";
  }

  function toast(msg, err) {
    ensureHost();
    const t = root.getElementById("toast");
    t.textContent = msg;
    t.className = err ? "err" : "";
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
  }

  // ---- aksi ----
  async function freshUrl(f) {
    const v = variantOf(f);
    if (!v) return null;
    if (v.client === "player") return v.url;
    const r = await request("resolve", { itag: f.itag, client: v.client }, 12000);
    return (r && r.url) || v.url;
  }
  async function sendIdm(f) {
    toast("Mengambil URL segar…");
    const url = await freshUrl(f);
    if (!url) { toast("URL nggak tersedia (cipher belum kepecahkan). Coba sumber lain.", true); return; }
    const name = fileName(f);
    let resp = null;
    try { resp = await chrome.runtime.sendMessage(["idm-af-dl", { url, filename: name, pageUrl: location.href }]); }
    catch (e) { resp = { ok: false, error: String(e) }; }
    if (resp && resp.ok) toast("Terkirim ke IDM ✔ " + name);
    else {
      toast("IDM: " + ((resp && resp.error) || "gagal") + " → fallback buka tab.", true);
      window.open(appendTitle(url, name), "_blank");
    }
  }
  async function testOne(f) {
    const v = variantOf(f);
    if (!v || !v.url) { testState[f.itag] = { ok: false, status: 0 }; paintDot(f.itag); return; }
    testState[f.itag] = { ok: null, status: -1 }; paintDot(f.itag);
    await request("test", { itag: f.itag, url: v.url }, 15000);
  }
  async function testAll() {
    if (!data) return;
    const list = data.formats.slice();
    let i = 0;
    const worker = async () => { while (i < list.length) { const f = list[i++]; await testOne(f); } };
    await Promise.all([worker(), worker(), worker()]);
    toast("Tes selesai.");
  }

  async function onClick(ev) {
    const b = ev.target.closest("button");
    if (!b) return;
    const act = b.dataset.act;
    if (!act) return;
    if (act === "close") { isOpen = false; render(); return; }
    if (act === "refresh") { post("refresh"); toast("Refresh…"); return; }
    if (act === "more") { post("clients", { clients: ["tv_downgraded", "ios_producer"] }); toast("Fetch client tambahan…"); return; }
    if (act === "testall") { testAll(); return; }
    const itag = parseInt(b.dataset.itag, 10);
    const f = data && data.formats.find(x => x.itag === itag);
    if (!f) return;
    if (act === "test") { testOne(f); return; }
    if (act === "copy") {
      const u = await freshUrl(f);
      if (!u) { toast("URL nggak tersedia 🔒", true); return; }
      try { await navigator.clipboard.writeText(u); toast("URL disalin ✔"); }
      catch (e) { toast("Gagal salin: " + e, true); }
      return;
    }
    if (act === "open") {
      const u = await freshUrl(f);
      if (u) window.open(appendTitle(u, fileName(f)), "_blank");
      else toast("URL nggak tersedia 🔒", true);
      return;
    }
    if (act === "idm") sendIdm(f);
  }
  function onChange(ev) {
    const s = ev.target.closest("select");
    if (s) sel[parseInt(s.dataset.itag, 10)] = s.value;
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => { ensureHost(); post("ready"); }, { once: true });
  else { ensureHost(); post("ready"); }
})();