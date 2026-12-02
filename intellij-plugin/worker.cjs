"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { scanProject } = require("./java-source.cjs");
const techspec = require("./techspec.js");
const JSZip = require("./jszip.min.js");

const markers = ["pom.xml", "build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts", "src/main/java"];
const ignored = new Set(["build", "buildSrc", "gradle", "node_modules", "out", "target"]);

async function statIfPresent(file) {
    try {
        return await fs.stat(file);
    } catch (error) {
        if (error.code === "ENOENT" || error.code === "ENOTDIR") return undefined;
        throw error;
    }
}

async function findSubprojects(root) {
    if ((await statIfPresent(path.join(root, "src", "main", "java")))?.isDirectory()) return [];
    const entries = await fs.readdir(root, { withFileTypes: true });
    const projects = [];
    for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith(".") || ignored.has(entry.name)) continue;
        const folder = path.join(root, entry.name);
        for (const marker of markers) {
            const stat = await statIfPresent(path.join(folder, marker));
            if (marker === "src/main/java" ? stat?.isDirectory() : stat?.isFile()) {
                projects.push(folder);
                break;
            }
        }
    }
    return projects.sort((a, b) => a.localeCompare(b));
}

async function main() {
    const request = JSON.parse(await fs.readFile("request.json", "utf8"));
    if (request.action === "open" || request.action === "scan") {
        const projects = request.action === "open" ? await findSubprojects(request.folder) : [];
        if (projects.length > 1) {
            process.stdout.write(JSON.stringify({ projects }));
            return;
        }
        const folder = projects[0] ?? request.folder;
        const { spec, warnings, fileCount } = await scanProject(folder);
        process.stdout.write(JSON.stringify({ folder, spec, warnings, fileCount, tags: techspec.listTags(spec) }));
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
