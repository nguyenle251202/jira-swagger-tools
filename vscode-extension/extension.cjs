"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const vscode = require("vscode");
const { scanProject } = require("./java-source.cjs");

function activate(context) {
    const output = vscode.window.createOutputChannel("VNPost Java API to Word");
    const extensionPath = context.extensionPath;
    let folder = vscode.workspace.workspaceFolders?.find(item => item.uri.scheme === "file")?.uri;
    let result;
    let busy = false;
    let status = "";
    let failed = false;

    async function assets() {
        const sourceRoot = path.join(extensionPath, "..", "web-extension");
        const root = await fs.stat(context.asAbsolutePath("lib")).then(() => extensionPath, () => sourceRoot);
        return {
            techspec: require(path.join(root, "lib", "techspec.js")),
            JSZip: require(path.join(root, "lib", "jszip.min.js")),
            templatePath: path.join(root, "template", "temp_vih.docx"),
        };
    }

    async function chooseFolder(defaultUri) {
        return (await vscode.window.showOpenDialog({
            defaultUri, canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
            openLabel: "Chọn thư mục",
        }))?.[0];
    }

    async function scan(uri, revealWarnings = false) {
        if (uri.scheme !== "file") throw new Error("Hãy chọn thư mục dự án trên hệ thống tệp cục bộ.");
        const { techspec } = await assets();
        const scanned = await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification, title: "Đang quét Controller Java", cancellable: true,
        }, (_, token) => scanProject(uri.fsPath, () => {
            if (token.isCancellationRequested) throw new vscode.CancellationError();
        }));
        output.clear();
        output.appendLine(`Đã đọc ${scanned.fileCount} file Java trong ${uri.fsPath}`);
        for (const warning of scanned.warnings) output.appendLine(warning);
        if (revealWarnings && scanned.warnings.length) output.show(true);
        return { ...scanned, tags: techspec.listTags(scanned.spec) };
    }

    async function exportWord(uri, spec, selectedTags, { projectName, author }) {
        const folderName = path.basename(uri.fsPath);
        const project = typeof projectName === "string" ? projectName.trim() : "";
        const destination = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.joinPath(uri, `${folderName}-API.docx`),
            filters: { "Tài liệu Word": ["docx"] },
            saveLabel: "Xuất đặc tả",
        });
        if (!destination) return;
        const { techspec, JSZip, templatePath } = await assets();
        const template = await fs.readFile(templatePath);
        const { data, stats } = await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification, title: "Đang tạo tài liệu Word",
        }, () => techspec.buildDocx(JSZip, template, spec, {
            onlyTags: selectedTags,
            tagOrder: selectedTags,
            projectName: `TÀI LIỆU ĐẶC TẢ API HỆ THỐNG ${project || folderName}`,
            projectCode: folderName.toUpperCase(),
            author: typeof author === "string" ? author.trim() : "",
            sourceMode: true,
        }));
        await vscode.workspace.fs.writeFile(destination, data);
        return `Đã xuất ${stats.operations} API từ ${stats.groups} Controller.`;
    }

    context.subscriptions.push(output, vscode.commands.registerCommand("vnpostJavaApi.exportWord", async resource => {
        try {
            const uri = resource instanceof vscode.Uri ? resource : await chooseFolder(folder);
            if (!uri) return;
            const { spec, tags } = await scan(uri, true);
            if (!tags.length) {
                await vscode.window.showWarningMessage("Không tìm thấy mapping Spring MVC có thể xuất trong thư mục đã chọn.");
                return;
            }
            const selected = await vscode.window.showQuickPick(tags.map(tag => ({
                label: tag.title, description: `${tag.count} API`, detail: tag.tag, id: tag.tag, picked: true,
            })), { canPickMany: true, placeHolder: "Chọn các Controller cần xuất" });
            if (!selected?.length) return;
            const projectName = await vscode.window.showInputBox({ title: "Tên dự án", value: path.basename(uri.fsPath) });
            if (projectName === undefined) return;
            const author = await vscode.window.showInputBox({
                title: "Người thực hiện", placeHolder: "Để trống để dùng tên trong mẫu Word",
            });
            if (author === undefined) return;
            const message = await exportWord(uri, spec, selected.map(item => item.id), { projectName, author });
            if (message) await vscode.window.showInformationMessage(message);
        } catch (error) {
            if (!(error instanceof vscode.CancellationError)) {
                output.appendLine(error.stack || String(error));
                await vscode.window.showErrorMessage(`Không xuất được đặc tả API. ${error.message}`);
            }
        }
    }));

    context.subscriptions.push(vscode.window.registerWebviewViewProvider("vnpostJavaApi.panel", {
        async resolveWebviewView(view) {
            const media = vscode.Uri.joinPath(context.extensionUri, "media");
            const webview = view.webview;
            let active = true;
            webview.options = { enableScripts: true, localResourceRoots: [media] };
            const state = () => {
                if (active) void webview.postMessage({
                    folder: folder?.fsPath, tags: result?.tags, warningCount: result?.warnings.length,
                    folderName: folder ? path.basename(folder.fsPath) : "",
                    busy, status, failed,
                });
            };
            const subscription = webview.onDidReceiveMessage(async message => {
                if (message?.type === "ready") { state(); return; }
                if (message?.type === "warnings") { output.show(true); return; }
                if (busy || !["choose", "scan", "export"].includes(message?.type)) return;
                busy = true;
                failed = false;
                status = message.type === "scan" ? "Đang quét mã nguồn…" : message.type === "export" ? "Đang chuẩn bị xuất Word…" : "";
                const previousResult = result;
                if (message.type === "scan") result = undefined;
                state();
                try {
                    if (message.type === "choose") {
                        const chosen = await chooseFolder(folder);
                        if (chosen && chosen.fsPath !== folder?.fsPath) { folder = chosen; result = undefined; }
                    } else if (message.type === "scan" && folder) {
                        result = await scan(folder);
                        status = result.tags.length ? `Đã đọc ${result.fileCount} file Java.` : "Không tìm thấy Controller có API để xuất.";
                    } else if (message.type === "export" && folder && result && Array.isArray(message.tags)) {
                        const selected = result.tags.filter(tag => message.tags.includes(tag.tag)).map(tag => tag.tag);
                        if (selected.length) status = await exportWord(folder, result.spec, selected, message) || "";
                    }
                } catch (error) {
                    if (error instanceof vscode.CancellationError) {
                        result = previousResult;
                        status = "Đã hủy quét.";
                    } else {
                        failed = true;
                        status = error.message;
                        output.appendLine(error.stack || String(error));
                    }
                } finally {
                    busy = false;
                    state();
                }
            });
            view.onDidDispose(() => { active = false; subscription.dispose(); });
            const html = await fs.readFile(context.asAbsolutePath("media/panel.html"), "utf8");
            const localUri = file => webview.asWebviewUri(vscode.Uri.joinPath(media, file)).toString();
            webview.html = html.replaceAll("{{CSP}}", webview.cspSource)
                .replaceAll("{{NONCE}}", randomBytes(18).toString("base64"))
                .replace("{{CSS}}", localUri("panel.css")).replace("{{JS}}", localUri("panel.js"));
        },
    }));
}

module.exports = { activate };
