"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const vscode = require("vscode");
const { scanProject } = require("./java-source.cjs");

function activate(context) {
    const output = vscode.window.createOutputChannel("VNPost Java API to Word");
    context.subscriptions.push(output);
    context.subscriptions.push(vscode.commands.registerCommand("vnpostJavaApi.exportWord", async resource => {
        try {
            const folder = resource instanceof vscode.Uri ? resource : (await vscode.window.showOpenDialog({
                canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
                openLabel: "Quét dự án Java",
            }))?.[0];
            if (!folder) return;
            if (folder.scheme !== "file") throw new Error("Hãy chọn thư mục dự án trên hệ thống tệp cục bộ.");

            const assets = await fs.stat(context.asAbsolutePath("lib")).then(() => context.extensionPath, () => path.dirname(context.extensionPath));
            const techspec = require(path.join(assets, "lib", "techspec.js"));
            const JSZip = require(path.join(assets, "lib", "jszip.min.js"));
            const { spec, warnings, fileCount } = await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification, title: "Đang quét Controller Java", cancellable: true,
            }, (_, token) => scanProject(folder.fsPath, () => {
                if (token.isCancellationRequested) throw new vscode.CancellationError();
            }));
            output.clear();
            output.appendLine(`Đã đọc ${fileCount} file Java trong ${folder.fsPath}`);
            for (const warning of warnings) output.appendLine(warning);
            if (warnings.length) output.show(true);

            const tags = techspec.listTags(spec);
            if (!tags.length) {
                await vscode.window.showWarningMessage("Không tìm thấy mapping Spring MVC có thể xuất trong thư mục đã chọn.");
                return;
            }
            const selected = await vscode.window.showQuickPick(tags.map(tag => ({
                label: tag.tag, description: `${tag.count} API`, picked: true,
            })), { canPickMany: true, placeHolder: "Chọn các Controller cần xuất" });
            if (!selected?.length) return;

            const project = path.basename(folder.fsPath);
            const destination = await vscode.window.showSaveDialog({
                defaultUri: vscode.Uri.joinPath(folder, `${project}-API.docx`),
                filters: { "Tài liệu Word": ["docx"] },
                saveLabel: "Xuất đặc tả",
            });
            if (!destination) return;
            const template = await fs.readFile(path.join(assets, "template", "temp_vih.docx"));
            const tagTitles = Object.fromEntries(selected.map(({ label }) => [label, label.split(".").at(-1)]));
            const { data, stats } = await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification, title: "Đang tạo tài liệu Word",
            }, () => techspec.buildDocx(JSZip, template, spec, {
                onlyTags: selected.map(item => item.label),
                tagTitles,
                projectName: `TÀI LIỆU ĐẶC TẢ API HỆ THỐNG ${project}`,
                sourceMode: true,
            }));
            await vscode.workspace.fs.writeFile(destination, data);
            await vscode.window.showInformationMessage(`Đã xuất ${stats.operations} API từ ${stats.groups} Controller.`);
        } catch (error) {
            if (!(error instanceof vscode.CancellationError)) {
                output.appendLine(error.stack || String(error));
                await vscode.window.showErrorMessage(`Không xuất được đặc tả API. ${error.message}`);
            }
        }
    }));
}

module.exports = { activate };
