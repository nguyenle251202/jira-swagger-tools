"use strict";
// Chuyển tab + nhớ tab đang dùng. Tab Swagger chỉ dò OpenAPI khi được mở lần đầu.
(function () {
  const tabs = [...document.querySelectorAll(".tab")];
  function show(name) {
    tabs.forEach((b) => {
      const on = b.dataset.tab === name;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on);
    });
    document.querySelectorAll(".panel").forEach((p) => {
      const on = p.id === "tab-" + name;
      p.classList.toggle("active", on);
      p.hidden = !on;
    });
    if (name === "techspec") {
      if (window.activateTechspecTab) window.activateTechspecTab();
      else window.__techspecTabActive = true; // init chưa xong -> báo để init tự kích hoạt
    }
    try { chrome.storage.local.set({ activeTab: name }); } catch (e) { /* bỏ qua */ }
  }
  tabs.forEach((b) => b.addEventListener("click", () => show(b.dataset.tab)));
  chrome.storage.local.get("activeTab").then((s) => {
    if (s && s.activeTab === "techspec") show("techspec");
  }).catch(() => {});
})();
