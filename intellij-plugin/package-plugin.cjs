"use strict";

const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const JSZip = require("../web-extension/lib/jszip.min.js");

async function addClasses(zip, root, directory = root) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name);
        if (entry.isDirectory()) await addClasses(zip, root, file);
        else if (entry.isFile() && entry.name.endsWith(".class")) {
            zip.file(path.relative(root, file).split(path.sep).join("/"), await fs.readFile(file));
        }
    }
}

async function main() {
    const [ideaHome, jdkHome] = process.argv.slice(2);
    if (!ideaHome) throw new Error('Cách dùng: node intellij-plugin/package-plugin.cjs "<thư mục IntelliJ IDEA>" ["<thư mục JDK>"]');
    const jdk = jdkHome || process.env.JAVA_HOME;
    const compiler = jdk ? path.join(jdk, "bin", process.platform === "win32" ? "javac.exe" : "javac") : "javac";
    const source = path.join(__dirname, "src", "main");
    const java = path.join(source, "java", "vnpost", "devtools");
    const descriptor = await fs.readFile(path.join(source, "resources", "META-INF", "plugin.xml"), "utf8");
    const version = descriptor.match(/<version>([^<]+)<\/version>/)[1];
    const name = "vnpost-java-api-to-word";
    const classes = await fs.mkdtemp(path.join(os.tmpdir(), "vnpost-idea-classes-"));
    const packageName = `${name}-${version}.zip`;
    const output = path.join(__dirname, packageName);
    const temporary = `${output}.${randomUUID()}.tmp`;
    try {
        const sources = (await fs.readdir(java)).filter(file => file.endsWith(".java")).map(file => path.join(java, file));
        execFileSync(compiler, [
            "--release", "21", "-encoding", "UTF-8", "-proc:none",
            "-classpath", path.join(ideaHome, "lib", "*"), "-d", classes, ...sources,
        ], { stdio: "inherit" });

        const jar = new JSZip();
        jar.file("META-INF/plugin.xml", descriptor);
        await addClasses(jar, classes);
        const assets = {
            "worker.cjs": "intellij-plugin/worker.cjs",
            "java-source.cjs": "vscode-extension/java-source.cjs",
            "techspec.js": "web-extension/lib/techspec.js",
            "jszip.min.js": "web-extension/lib/jszip.min.js",
            "temp_vih.docx": "web-extension/template/temp_vih.docx",
        };
        for (const [file, from] of Object.entries(assets)) {
            jar.file("worker/" + file, await fs.readFile(path.join(__dirname, "..", from)));
        }
        const plugin = new JSZip();
        plugin.file(`${name}/lib/${name}.jar`, await jar.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
        await fs.writeFile(temporary, await plugin.generateAsync({ type: "nodebuffer" }));
        await fs.rename(temporary, output);
    } finally {
        await fs.rm(temporary, { force: true });
        const [target, tempRoot] = await Promise.all([fs.realpath(classes), fs.realpath(os.tmpdir())]);
        if (path.relative(tempRoot, path.dirname(target)) === "" && path.basename(target).startsWith("vnpost-idea-classes-")) {
            await fs.rm(target, { recursive: true, force: true });
        }
    }

    const prefix = `${name}-`;
    const versionedPackage = /^\d+\.\d+\.\d+(?:-[\da-z.-]+)?(?:\+[\da-z.-]+)?\.zip$/i;
    for (const entry of await fs.readdir(__dirname, { withFileTypes: true })) {
        if (entry.isFile() && entry.name !== packageName && entry.name.startsWith(prefix)
            && versionedPackage.test(entry.name.slice(prefix.length))) {
            await fs.rm(path.join(__dirname, entry.name), { force: true });
        }
    }
    console.log(output);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
