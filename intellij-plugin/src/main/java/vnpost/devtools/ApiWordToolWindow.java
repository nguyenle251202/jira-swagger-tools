package vnpost.devtools;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.intellij.openapi.fileChooser.FileChooser;
import com.intellij.openapi.fileChooser.FileChooserDescriptorFactory;
import com.intellij.openapi.fileChooser.FileChooserFactory;
import com.intellij.openapi.fileChooser.FileSaverDescriptor;
import com.intellij.openapi.progress.ProgressIndicator;
import com.intellij.openapi.progress.Task;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.ui.ComboBox;
import com.intellij.openapi.ui.Messages;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.openapi.wm.ToolWindow;
import com.intellij.openapi.wm.ToolWindowFactory;
import com.intellij.openapi.wm.ToolWindowManager;
import com.intellij.ui.CheckBoxList;
import com.intellij.ui.components.JBLabel;
import com.intellij.ui.components.JBScrollPane;
import com.intellij.ui.components.JBTextArea;
import com.intellij.ui.components.JBTextField;
import com.intellij.ui.content.ContentFactory;
import com.intellij.util.ui.JBUI;
import org.jetbrains.annotations.NotNull;

import javax.swing.Box;
import javax.swing.BoxLayout;
import javax.swing.JButton;
import javax.swing.JComponent;
import javax.swing.DefaultListCellRenderer;
import javax.swing.JList;
import javax.swing.JPanel;
import java.awt.BorderLayout;
import java.awt.Component;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Path;
import java.util.List;

public final class ApiWordToolWindow implements ToolWindowFactory {
    static final String ID = "VNPost API";

    @Override
    public void createToolWindowContent(@NotNull Project project, @NotNull ToolWindow toolWindow) {
        Panel panel = new Panel(project);
        toolWindow.getContentManager().addContent(ContentFactory.getInstance().createContent(panel, "", false));
        ToolWindowManager.getInstance(project).invokeLater(panel::openCurrentProject);
    }

    static final class Panel extends JPanel {
        private record Controller(String tag, String title, int count) {}

        private final Project project;
        private final ApiWordWorker worker = new ApiWordWorker();
        private final JBTextField folderField = new JBTextField();
        private final ComboBox<Path> subprojects = new ComboBox<>();
        private final JPanel subprojectField;
        private final JBTextField projectName = new JBTextField();
        private final JBTextField author = new JBTextField();
        private final JButton choose = new JButton("Chọn thư mục…");
        private final JButton scan = new JButton("Quét API");
        private final JButton toggle = new JButton("Bỏ chọn tất cả");
        private final JButton export = new JButton("Xuất Word…");
        private final JButton warnings = new JButton("Xem cảnh báo");
        private final JBLabel status = new JBLabel("Chọn thư mục dự án để bắt đầu.");
        private final JBLabel summary = new JBLabel();
        private final CheckBoxList<Controller> controllers = new CheckBoxList<>();
        private Path openedFolder;
        private Path pendingFolder;
        private Path folder;
        private JsonObject result;
        private boolean busy;

        Panel(Project project) {
            super(new BorderLayout(0, JBUI.scale(10)));
            this.project = project;
            setBorder(JBUI.Borders.empty(12));

            JPanel form = new JPanel();
            form.setLayout(new BoxLayout(form, BoxLayout.Y_AXIS));
            JPanel folderButtons = new JPanel(new BorderLayout(JBUI.scale(6), 0));
            folderButtons.add(choose, BorderLayout.CENTER);
            folderButtons.add(scan, BorderLayout.EAST);
            folderField.setEditable(false);
            addField(form, "Thư mục dự án", folderField);
            subprojectField = addField(form, "Dự án con", subprojects);
            subprojectField.setVisible(false);
            subprojects.setRenderer(new DefaultListCellRenderer() {
                @Override
                public Component getListCellRendererComponent(JList<?> list, Object value, int index, boolean selected, boolean focused) {
                    String label = value instanceof Path path ? path.getFileName().toString() : "Chọn dự án con…";
                    return super.getListCellRendererComponent(list, label, index, selected, focused);
                }
            });
            form.add(folderButtons);
            form.add(Box.createVerticalStrut(JBUI.scale(8)));
            addField(form, "Tên dự án trên bìa", projectName);
            addField(form, "Người thực hiện", author);
            author.getEmptyText().setText("Dùng tên trong mẫu Word nếu để trống");
            add(form, BorderLayout.NORTH);

            JPanel results = new JPanel(new BorderLayout(0, JBUI.scale(5)));
            JPanel header = new JPanel(new BorderLayout());
            header.add(new JBLabel("Controller"), BorderLayout.WEST);
            header.add(toggle, BorderLayout.EAST);
            results.add(header, BorderLayout.NORTH);
            controllers.getEmptyText().setText("Danh sách sẽ hiện sau khi quét API");
            results.add(new JBScrollPane(controllers), BorderLayout.CENTER);
            results.add(summary, BorderLayout.SOUTH);
            add(results, BorderLayout.CENTER);

            JPanel footer = new JPanel();
            footer.setLayout(new BoxLayout(footer, BoxLayout.Y_AXIS));
            JPanel exportButtons = new JPanel(new BorderLayout(JBUI.scale(6), 0));
            exportButtons.add(export, BorderLayout.CENTER);
            exportButtons.add(warnings, BorderLayout.EAST);
            footer.add(exportButtons);
            JPanel statusRow = new JPanel(new BorderLayout());
            statusRow.add(status, BorderLayout.CENTER);
            footer.add(statusRow);
            add(footer, BorderLayout.SOUTH);

            choose.addActionListener(event -> chooseFolder());
            scan.addActionListener(event -> scanFolder());
            subprojects.addActionListener(event -> {
                if (!busy && subprojects.getSelectedItem() instanceof Path selected && !selected.equals(folder)) {
                    selectFolder(selected);
                    scanFolder();
                }
            });
            export.addActionListener(event -> exportWord());
            toggle.addActionListener(event -> {
                var all = controllers.getAllItems();
                boolean select = controllers.getCheckedItems().size() < all.size();
                all.forEach(controller -> controllers.setItemSelected(controller, select));
                updateControls();
            });
            controllers.setCheckBoxListListener((index, selected) -> updateControls());
            warnings.addActionListener(event -> showWarnings());
            updateControls();
        }

        private static JPanel addField(JPanel form, String title, JComponent input) {
            JPanel field = new JPanel(new BorderLayout(0, JBUI.scale(3)));
            JBLabel label = new JBLabel(title);
            label.setLabelFor(input);
            field.setBorder(JBUI.Borders.emptyBottom(6));
            field.add(label, BorderLayout.NORTH);
            field.add(input, BorderLayout.CENTER);
            form.add(field);
            return field;
        }

        private void chooseFolder() {
            var descriptor = FileChooserDescriptorFactory.createSingleFolderDescriptor().withTitle("Chọn thư mục dự án Java");
            VirtualFile chosen = FileChooser.chooseFile(descriptor, this, project, null);
            if (chosen != null) openFolder(chosen.toNioPath());
        }

        void openCurrentProject() {
            if (openedFolder == null && !project.isDisposed() && project.getBasePath() != null) {
                openFolder(Path.of(project.getBasePath()));
            }
        }

        void openFolder(Path selected) {
            if (busy) {
                if (!selected.equals(openedFolder)) pendingFolder = selected;
                return;
            }
            openedFolder = selected;
            selectFolder(selected);
            subprojectField.setVisible(false);
            runTask("Đang nhận diện dự án Java…", request("open"), null, opened -> {
                if (!opened.has("projects")) {
                    Path scannedFolder = Path.of(opened.get("folder").getAsString());
                    if (!scannedFolder.equals(folder)) selectFolder(scannedFolder);
                    showScan(opened);
                    return;
                }
                selectFolder(null);
                subprojects.removeAllItems();
                for (JsonElement item : opened.getAsJsonArray("projects")) {
                    subprojects.addItem(Path.of(item.getAsString()));
                }
                subprojects.setSelectedIndex(-1);
                subprojectField.setVisible(true);
                status.setText("Chọn dự án con để quét API.");
            });
        }

        private void selectFolder(Path selected) {
            folder = selected;
            folderField.setText(selected == null ? openedFolder.toString() : selected.toString());
            projectName.setText(selected == null ? "" : folderName());
            result = null;
            controllers.clear();
        }

        private String folderName() {
            Path name = folder.getFileName();
            return name == null ? "" : name.toString();
        }

        private JsonObject request(String action) {
            JsonObject request = new JsonObject();
            request.addProperty("action", action);
            request.addProperty("folder", folder.toString());
            return request;
        }

        private void scanFolder() {
            runTask("Đang quét Controller Java…", request("scan"), null, this::showScan);
        }

        private void showScan(JsonObject scanned) {
            result = scanned;
            controllers.clear();
            for (JsonElement item : scanned.getAsJsonArray("tags")) {
                JsonObject tag = item.getAsJsonObject();
                Controller controller = new Controller(tag.get("tag").getAsString(), tag.get("title").getAsString(), tag.get("count").getAsInt());
                controllers.addItem(controller, controller.title() + " · " + controller.count() + " API", true);
            }
            status.setText(controllers.getAllItems().isEmpty()
                    ? "Không tìm thấy mapping Spring MVC."
                    : "Đã quét " + scanned.get("fileCount").getAsInt() + " file Java.");
        }

        private void exportWord() {
            var descriptor = new FileSaverDescriptor("Xuất đặc tả API", "Chọn nơi lưu tài liệu Word", "docx");
            var dialog = FileChooserFactory.getInstance().createSaveFileDialog(descriptor, project);
            var destination = dialog.save(folder, folderName() + "-API.docx");
            if (destination == null) return;
            JsonObject request = request("export");
            request.add("spec", result.getAsJsonObject("spec"));
            JsonArray selected = new JsonArray();
            controllers.getCheckedItems().forEach(controller -> selected.add(controller.tag()));
            request.add("selectedTags", selected);
            request.addProperty("projectName", projectName.getText());
            request.addProperty("author", author.getText());
            runTask("Đang tạo tài liệu Word…", request, destination.getFile().toPath(), stats ->
                    status.setText("Đã xuất " + stats.get("operations").getAsInt() + " API · " + destination.getFile().getName()));
        }

        private void showWarnings() {
            List<String> lines = result.getAsJsonArray("warnings").asList().stream().map(JsonElement::getAsString).toList();
            JBTextArea text = new JBTextArea(String.join("\n", lines), 16, 64);
            text.setEditable(false);
            text.setLineWrap(true);
            text.setWrapStyleWord(true);
            javax.swing.JOptionPane.showMessageDialog(this, new JBScrollPane(text), "Cảnh báo khi quét API", javax.swing.JOptionPane.WARNING_MESSAGE);
        }

        private void runTask(String title, JsonObject request, Path destination, java.util.function.Consumer<JsonObject> onSuccess) {
            busy = true;
            status.setText(title);
            updateControls();
            new Task.Backgroundable(project, title, true) {
                private JsonObject response;

                @Override public void run(@NotNull ProgressIndicator indicator) {
                    indicator.setIndeterminate(true);
                    try {
                        response = worker.run(request, destination, indicator);
                    } catch (IOException error) {
                        throw new UncheckedIOException(error);
                    }
                }

                @Override public void onSuccess() { if (!project.isDisposed()) onSuccess.accept(response); }
                @Override public void onCancel() { status.setText("Đã hủy thao tác."); }
                @Override public void onThrowable(@NotNull Throwable error) {
                    String message = error instanceof UncheckedIOException io ? io.getCause().getMessage() : error.getMessage();
                    status.setText("Thao tác thất bại.");
                    if (!project.isDisposed()) Messages.showErrorDialog(project, message, "VNPost API");
                }
                @Override public void onFinished() {
                    busy = false;
                    updateControls();
                    Path next = pendingFolder;
                    pendingFolder = null;
                    if (next != null && !project.isDisposed()) openFolder(next);
                }
            }.queue();
        }

        private void updateControls() {
            List<Controller> checked = controllers.getCheckedItems();
            int total = controllers.getAllItems().size();
            boolean allSelected = total == checked.size();
            choose.setEnabled(!busy);
            subprojects.setEnabled(!busy);
            scan.setEnabled(!busy && folder != null);
            projectName.setEnabled(!busy && folder != null);
            author.setEnabled(!busy && folder != null);
            controllers.setEnabled(!busy);
            toggle.setEnabled(!busy && total > 0);
            toggle.setText(allSelected ? "Bỏ chọn tất cả" : "Chọn tất cả");
            export.setEnabled(!busy && !checked.isEmpty());
            warnings.setVisible(result != null && !result.getAsJsonArray("warnings").isEmpty());
            warnings.setEnabled(!busy);
            summary.setText(checked.size() + "/" + total + " Controller · " + checked.stream().mapToInt(Controller::count).sum() + " API");
        }
    }
}
