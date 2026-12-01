"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const JSZip = require("../web-extension/lib/jszip.min.js");
const pkg = require("./package.json");

async function main() {
    const extensionFiles = {
        "package.json": "vscode-extension/package.json",
        "extension.cjs": "vscode-extension/extension.cjs",
        "java-source.cjs": "vscode-extension/java-source.cjs",
        "README.md": "vscode-extension/README.md",
        "media/icon.png": "vscode-extension/media/icon.png",
        "media/panel.html": "vscode-extension/media/panel.html",
        "media/panel.css": "vscode-extension/media/panel.css",
        "media/panel.js": "vscode-extension/media/panel.js",
        "lib/techspec.js": "web-extension/lib/techspec.js",
        "lib/jszip.min.js": "web-extension/lib/jszip.min.js",
        "template/temp_vih.docx": "web-extension/template/temp_vih.docx",
    };
    const zip = new JSZip();
    zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="vsixmanifest" ContentType="text/xml"/>
  <Default Extension="json" ContentType="application/json"/>
  <Default Extension="cjs" ContentType="application/javascript"/>
  <Default Extension="js" ContentType="application/javascript"/>
  <Default Extension="md" ContentType="text/markdown"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="html" ContentType="text/html"/>
  <Default Extension="css" ContentType="text/css"/>
  <Default Extension="docx" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document"/>
</Types>`);
    zip.file("extension.vsixmanifest", `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="${pkg.name}" Version="${pkg.version}" Publisher="${pkg.publisher}"/>
    <DisplayName>${pkg.displayName}</DisplayName>
    <Description xml:space="preserve">${pkg.description}</Description>
    <Categories>Other</Categories>
    <Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="${pkg.engines.vscode}"/></Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
  </Assets>
</PackageManifest>`);
    for (const [destination, source] of Object.entries(extensionFiles)) {
        zip.file("extension/" + destination, await fs.readFile(path.join(__dirname, "..", source)));
    }
    const prefix = `${pkg.name}-`;
    const packageName = `${prefix}${pkg.version}.vsix`;
    const filename = path.join(__dirname, packageName);
    const temporaryFile = `${filename}.${randomUUID()}.tmp`;
    try {
        await fs.writeFile(temporaryFile, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
        await fs.rename(temporaryFile, filename);
    } finally {
        await fs.rm(temporaryFile, { force: true });
    }

    const versionedPackage = /^\d+\.\d+\.\d+(?:-[\da-z.-]+)?(?:\+[\da-z.-]+)?\.vsix$/i;
    for (const entry of await fs.readdir(__dirname, { withFileTypes: true })) {
        if (entry.isFile() && entry.name !== packageName && entry.name.startsWith(prefix)
            && versionedPackage.test(entry.name.slice(prefix.length))) {
            await fs.rm(path.join(__dirname, entry.name), { force: true });
        }
    }
    console.log(filename);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
