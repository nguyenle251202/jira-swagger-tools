"use strict";

const vscode = acquireVsCodeApi();
const element = id => document.getElementById(id);
const list = element("tags");
const projectName = element("project-name");
const author = element("author");
let currentFolder;
let tags = [];
let checked = new Set();
let envelope = {};
const saved = vscode.getState();

function updateControls() {
    const busy = envelope.busy;
    element("choose").disabled = Boolean(busy);
    element("scan").disabled = Boolean(busy || !currentFolder);
    element("export").disabled = Boolean(busy || !checked.size);
    element("toggle").disabled = Boolean(busy);
    projectName.disabled = author.disabled = Boolean(busy || !currentFolder);
    element("toggle").textContent = checked.size === tags.length ? "Bỏ chọn tất cả" : "Chọn tất cả";
    list.querySelectorAll("input").forEach(input => { input.disabled = Boolean(busy); });
    const operationCount = tags.reduce((sum, tag) => sum + (checked.has(tag.tag) ? tag.count : 0), 0);
    element("summary").textContent = `${checked.size}/${tags.length} Controller · ${operationCount} API`;
}

function saveState() {
    vscode.setState({ folder: currentFolder, checked: [...checked], projectName: projectName.value, author: author.value });
}

function renderTags() {
    list.replaceChildren();
    for (const tag of tags) {
        const item = document.createElement("li");
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = checked.has(tag.tag);
        const text = document.createElement("span");
        text.textContent = tag.title;
        text.title = tag.tag;
        const count = document.createElement("small");
        count.textContent = `${tag.count} API`;
        text.append(count);
        input.addEventListener("change", () => {
            if (input.checked) checked.add(tag.tag);
            else checked.delete(tag.tag);
            saveState();
            updateControls();
        });
        label.append(input, text);
        item.append(label);
        list.append(item);
    }
}

window.addEventListener("message", ({ data }) => {
    const previous = envelope;
    envelope = data;
    currentFolder = data.folder;
    if (data.folder !== previous.folder) {
        const restored = previous.folder === undefined && saved?.folder === data.folder ? saved.projectName : undefined;
        projectName.value = restored ?? data.folderName.toUpperCase();
    }
    if (JSON.stringify(data.tags) !== JSON.stringify(previous.tags) || data.folder !== previous.folder) {
        tags = data.tags || [];
        const remembered = !previous.tags && !previous.busy && saved?.folder === data.folder ? saved.checked : undefined;
        checked = new Set(tags.filter(tag => !remembered || remembered.includes(tag.tag)).map(tag => tag.tag));
        renderTags();
    }
    saveState();
    element("folder").textContent = currentFolder || "Chưa chọn thư mục";
    element("controllers").hidden = !tags.length;
    element("status").textContent = data.status || "";
    element("status").classList.toggle("error", Boolean(data.failed));
    element("warnings").hidden = !data.warningCount;
    element("warnings").textContent = `Xem ${data.warningCount} cảnh báo quét`;
    updateControls();
});

for (const type of ["choose", "scan", "export"]) {
    element(type).addEventListener("click", () => {
        envelope.busy = true;
        updateControls();
        if (type === "export") {
            vscode.postMessage({ type, tags: [...checked], projectName: projectName.value, author: author.value });
        } else {
            vscode.postMessage({ type });
        }
    });
}
element("warnings").addEventListener("click", () => vscode.postMessage({ type: "warnings" }));
element("toggle").addEventListener("click", () => {
    checked = new Set(checked.size === tags.length ? [] : tags.map(tag => tag.tag));
    list.querySelectorAll("input").forEach((input, index) => { input.checked = checked.has(tags[index].tag); });
    saveState();
    updateControls();
});
projectName.addEventListener("input", saveState);
author.addEventListener("input", saveState);
author.value = saved?.author ?? "";

vscode.postMessage({ type: "ready" });
