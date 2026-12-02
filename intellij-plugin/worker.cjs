"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { scanProject } = require("./java-source.cjs");
const techspec = require("./techspec.js");
const JSZip = require("./jszip.min.js");

async function main() {
    const request = JSON.parse(await fs.readFile("request.json", "utf8"));
    if (request.action === "scan") {
        const { spec, warnings, fileCount } = await scanProject(request.folder);
        process.stdout.write(JSON.stringify({ spec, warnings, fileCount, tags: techspec.listTags(spec) }));
        return;
    }

    if (request.action !== "export") throw new Error("Thao tác không hợp lệ.");
    const folderName = path.basename(request.folder);
    const selected = new Set(request.selectedTags);
    const tags = techspec.listTags(request.spec).map(tag => tag.tag).filter(tag => selected.has(tag));
    if (!tags.length) throw new Error("Hãy chọn ít nhất một Controller.");
    const project = request.projectName.trim() || folderName;
    const template = await fs.readFile(path.join(__dirname, "temp_vih.docx"));
    const { data, stats } = await techspec.buildDocx(JSZip, template, request.spec, {
        onlyTags: tags,
        tagOrder: tags,
        projectName: `TÀI LIỆU ĐẶC TẢ API HỆ THỐNG ${project}`,
        projectCode: folderName.toUpperCase(),
        author: request.author.trim(),
        sourceMode: true,
    });
    await fs.writeFile("document.docx", data);
    process.stdout.write(JSON.stringify(stats));
}

main().catch(error => {
    process.stderr.write(error.message || String(error));
    process.exitCode = 1;
});
