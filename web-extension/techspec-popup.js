"use strict";
const $ = (id) => document.getElementById(id);
const state = { spec: null, templateBuf: null, tags: [], specLabel: "" };

function setStatus(msg, cls) { const s = $("tsStatus"); s.textContent = msg; s.className = cls || ""; }

// ---------------------------------------------------------------- chạy TRONG tab (inject)
// Hai hàm dưới đây phải tự chứa (không dùng biến ngoài) vì được serialize vào trang.
async function probeInPage(auth) {
  const headers = auth ? { Authorization: auth } : {};
  const isSpec = (j) => j && typeof j === "object" && j.paths && (j.openapi || j.swagger);
  const get = async (u) => {
    try {
      const r = await fetch(u, { credentials: "include", headers });
      if (!r.ok) return null;
      return JSON.parse((await r.text()).replace(/^\uFEFF/, ""));
    } catch (e) { return null; }
  };
  const found = [], seen = new Set();
  const add = async (name, u) => {
    let abs; try { abs = new URL(u, location.href).href; } catch (e) { return; }
    if (seen.has(abs)) return; seen.add(abs);
    const j = await get(abs);
    if (isSpec(j)) found.push({ name, url: abs, title: (j.info && j.info.title) || "", paths: Object.keys(j.paths).length });
  };

  if (/json/i.test(document.contentType || "")) await add("Trang hiện tại", location.href);
  const q = new URLSearchParams(location.search);
  if (q.get("url")) await add("Tham số ?url", q.get("url"));
  if (q.get("configUrl")) {
    const cfg = await get(new URL(q.get("configUrl"), location.href).href);
    if (cfg) {
      const list = Array.isArray(cfg.urls) && cfg.urls.length ? cfg.urls : cfg.url ? [{ name: "configUrl", url: cfg.url }] : [];
      for (const u of list) await add(u.name || u.url, new URL(u.url, location.href).href);
    }
  }
  const inp = document.querySelector(".download-url-input");
  if (inp && inp.value) await add("Swagger UI", inp.value);

  const prefix = location.pathname.replace(/\/(swagger-ui|swagger|docs|redoc|api-docs|v3\/api-docs)(\/.*)?$/i, "");
  const dir = new URL(".", location.href).href.replace(/\/$/, "");
  const bases = [...new Set([location.origin + prefix, dir, location.origin])];
  for (const b of bases) {
    for (const c of ["/v3/api-docs/swagger-config", "/swagger-config", "/swagger-ui/swagger-config"]) {
      const cfg = await get(b + c);
      if (!cfg) continue;
      const list = Array.isArray(cfg.urls) && cfg.urls.length ? cfg.urls : cfg.url ? [{ name: "default", url: cfg.url }] : [];
      for (const u of list) {
        await add(u.name || u.url, new URL(u.url, b + "/").href);
        await add(u.name || u.url, new URL(u.url, location.origin).href);
      }
    }
  }
  if (!found.length) {
    for (const b of bases) {
      for (const p of ["/v3/api-docs", "/v2/api-docs", "/openapi.json", "/swagger.json", "/api-docs", "/swagger/v1/swagger.json"]) {
        await add(p, b + p);
      }
    }
  }
  return { page: location.href, found };
}

async function fetchInPage(url, auth) {
  try {
    const r = await fetch(url, { credentials: "include", headers: auth ? { Authorization: auth } : {} });
    if (!r.ok) return { error: "HTTP " + r.status };
    return { text: await r.text() };
  } catch (e) { return { error: String(e) }; }
}

async function inActiveTab(func, args) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) throw new Error("Không tìm thấy tab đang mở");
  const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args });
  return res.result;
}

// ---------------------------------------------------------------- UI
function parseTitles() {
  const t = $("titles").value.trim();
  if (!t) return {};
  try { const o = JSON.parse(t); return o && typeof o === "object" ? o : {}; }
  catch (e) { throw new Error("Tên chương tuỳ chỉnh không phải JSON hợp lệ: " + e.message); }
}

function renderTags() {
  const wrap = $("tagsWrap");
  if (!state.spec) { wrap.hidden = true; return; }
  let titles = {};
  try { titles = parseTitles(); } catch (e) { /* bỏ qua khi đang gõ */ }
  const checked = new Set([...document.querySelectorAll("#tags input:checked")].map((i) => i.value));
  const first = !document.querySelector("#tags input");
  state.tags = TechSpec.listTags(state.spec, titles);
  $("tags").innerHTML = "";
  for (const t of state.tags) {
    const l = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox"; cb.value = t.tag; cb.checked = first || checked.has(t.tag);
    cb.addEventListener("change", updateCount);
    const sp = document.createElement("span"); sp.textContent = t.title + " ";
    const sm = document.createElement("small"); sm.textContent = `· ${t.tag} (${t.count} API)`;
    l.append(cb, sp, sm); $("tags").append(l);
  }
  wrap.hidden = false; updateCount();
}

function updateCount() {
  const n = document.querySelectorAll("#tags input:checked").length;
  $("tagCount").textContent = `(${n}/${state.tags.length})`;
  $("go").disabled = !(state.spec && n);
}

function loadSpec(obj, label) {
  if (!TechSpec.isOpenApi(obj)) throw new Error("Dữ liệu không phải OpenAPI/Swagger JSON (thiếu 'paths').");
  state.spec = obj; state.specLabel = label;
  $("tags").innerHTML = ""; renderTags();
  const nOps = state.tags.reduce((a, t) => a + t.count, 0);
  setStatus(`Đã nạp: ${label}\n${nOps} API · ${state.tags.length} nhóm.`, "ok");
}

async function loadFromUrl(url) {
  setStatus("Đang tải spec…");
  let r = await inActiveTab(fetchInPage, [url, $("auth").value.trim()]);
  if (r.error) r = await fetchInPage(url, $("auth").value.trim()); // thử lại từ popup (khác origin, server cho CORS)
  if (r.error) throw new Error("Không tải được spec (" + r.error + "). Thử nhập Authorization hoặc chọn file .json.");
  loadSpec(JSON.parse(r.text.replace(/^\uFEFF/, "")), url);
}

async function scan() {
  state.spec = null; renderTags(); $("go").disabled = true;
  const sel = $("source");
  sel.innerHTML = '<option value="">Đang dò tab hiện tại…</option>';
  setStatus("Đang dò OpenAPI trên tab hiện tại…");
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    $("tabUrl").textContent = "Tab: " + ((tab && tab.url) || "?");
    const res = await inActiveTab(probeInPage, [$("auth").value.trim()]);
    sel.innerHTML = "";
    if (!res.found.length) {
      sel.innerHTML = '<option value="">Không thấy OpenAPI trên tab này</option>';
      setStatus("Không dò được OpenAPI trên tab này.\nMở trang Swagger UI / /v3/api-docs, nhập Authorization (nếu cần) rồi 'Dò lại', hoặc chọn file .json.", "err");
      return;
    }
    for (const f of res.found) {
      const o = document.createElement("option");
      o.value = f.url; o.textContent = `${f.name}${f.title ? " — " + f.title : ""} (${f.paths} path)`;
      sel.append(o);
    }
    await loadFromUrl(sel.value);
  } catch (e) {
    sel.innerHTML = '<option value="">Không đọc được tab này</option>';
    setStatus((e && e.message) || String(e), "err");
  }
}

async function generate() {
  try {
    $("go").disabled = true; setStatus("Đang sinh tài liệu…");
    await new Promise((r) => setTimeout(r, 30)); // cho UI kịp vẽ
    const tagTitles = parseTitles();
    const only = [...document.querySelectorAll("#tags input:checked")].map((i) => i.value);
    const onlyTags = only.length === state.tags.length ? null : only;
    if (!state.templateBuf) {
      const r = await fetch(chrome.runtime.getURL("template/temp_vih.docx"));
      state.templateBuf = await r.arrayBuffer();
    }
    const { data, stats } = await TechSpec.buildDocx(JSZip, state.templateBuf, state.spec, {
      onlyTags, tagTitles, projectName: $("project").value, projectCode: $("code").value, author: $("author").value, exportDate: new Date(),
    });
    const name = $("fname").value.trim() || "Techspec.docx";
    const blob = new Blob([data], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = /\.docx$/i.test(name) ? name : name + ".docx";
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    setStatus(`✔ Đã xuất ${a.download}\n${stats.groups} nhóm · ${stats.operations} API · ${(data.length / 1024).toFixed(0)} KB\nMở file bằng Word, chọn "Yes" để cập nhật mục lục.`, "ok");
  } catch (e) {
    setStatus("Lỗi: " + ((e && e.message) || e), "err");
  } finally { updateCount(); }
}

// ---------------------------------------------------------------- sự kiện
$("go").addEventListener("click", generate);
$("rescan").addEventListener("click", scan);
$("manualGo").addEventListener("click", () => {
  const u = $("manual").value.trim(); if (!u) return;
  loadFromUrl(u).catch((x) => setStatus(x.message, "err"));
});
$("source").addEventListener("change", (e) => { if (e.target.value) loadFromUrl(e.target.value).catch((x) => setStatus(x.message, "err")); });
$("pick").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { loadSpec(JSON.parse((await f.text()).replace(/^\uFEFF/, "")), f.name); }
  catch (x) { setStatus("File không hợp lệ: " + x.message, "err"); }
});
$("tplPick").addEventListener("click", () => $("tplFile").click());
$("tplFile").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  state.templateBuf = await f.arrayBuffer(); $("tplName").textContent = f.name;
});
$("titles").addEventListener("input", () => { chrome.storage.local.set({ titles: $("titles").value }); renderTags(); });
$("fname").addEventListener("input", () => chrome.storage.local.set({ fname: $("fname").value }));
$("project").addEventListener("input", () => chrome.storage.local.set({ project: $("project").value }));
$("code").addEventListener("input", () => chrome.storage.local.set({ code: $("code").value }));
$("author").addEventListener("input", () => chrome.storage.local.set({ author: $("author").value }));

(async function init() {
  const s = await chrome.storage.local.get(["titles", "fname", "project", "code", "author"]);
  if (s.titles) $("titles").value = s.titles;
  if (s.fname) $("fname").value = s.fname;
  if (s.project) $("project").value = s.project;
  if (s.code) $("code").value = s.code;
  if (s.author) $("author").value = s.author;
  // Chỉ dò tab khi người dùng mở tab Swagger lần đầu (tránh gọi fetch vào trang Jira vô ích)
  let scanned = false;
  window.activateTechspecTab = () => { if (!scanned) { scanned = true; scan(); } };
  if (window.__techspecTabActive) window.activateTechspecTab();
})();
