package vnpost.devtools;

import com.intellij.openapi.actionSystem.ActionUpdateThread;
import com.intellij.openapi.actionSystem.AnAction;
import com.intellij.openapi.actionSystem.AnActionEvent;
import com.intellij.openapi.actionSystem.CommonDataKeys;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.openapi.wm.ToolWindowManager;
import org.jetbrains.annotations.NotNull;

public final class ExportApiWordAction extends AnAction {
    @Override
    public @NotNull ActionUpdateThread getActionUpdateThread() {
        return ActionUpdateThread.BGT;
    }

    @Override
    public void update(@NotNull AnActionEvent event) {
        VirtualFile folder = event.getData(CommonDataKeys.VIRTUAL_FILE);
        event.getPresentation().setEnabledAndVisible(event.getProject() != null && localFolder(folder));
    }

    @Override
    public void actionPerformed(@NotNull AnActionEvent event) {
        Project project = event.getProject();
        VirtualFile folder = event.getData(CommonDataKeys.VIRTUAL_FILE);
        if (project == null || !localFolder(folder)) return;
        var window = ToolWindowManager.getInstance(project).getToolWindow(ApiWordToolWindow.ID);
        if (window == null) return;
        window.activate(() -> {
            var content = window.getContentManager().getSelectedContent();
            if (content != null && content.getComponent() instanceof ApiWordToolWindow.Panel panel) {
                panel.selectFolder(folder.toNioPath());
            }
        });
    }

    private static boolean localFolder(VirtualFile folder) {
        return folder != null && folder.isDirectory() && folder.isInLocalFileSystem();
    }
}
