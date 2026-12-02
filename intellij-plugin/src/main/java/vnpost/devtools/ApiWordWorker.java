package vnpost.devtools;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.progress.ProcessCanceledException;
import com.intellij.openapi.progress.ProgressIndicator;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.List;
import java.util.concurrent.TimeUnit;

final class ApiWordWorker {
    private static final Logger LOG = Logger.getInstance(ApiWordWorker.class);
    private static final List<String> ASSETS = List.of("worker.cjs", "java-source.cjs", "techspec.js", "jszip.min.js", "temp_vih.docx");

    JsonObject run(JsonObject request, Path destination, ProgressIndicator indicator) throws IOException {
        Path directory = Files.createTempDirectory("vnpost-api-");
        Path output = directory.resolve("output.json");
        Path errors = directory.resolve("errors.txt");
        Process process = null;
        try {
            for (String name : ASSETS) {
                try (InputStream source = ApiWordWorker.class.getResourceAsStream("/worker/" + name)) {
                    if (source == null) throw new IOException("Thiếu tài nguyên " + name);
                    Files.copy(source, directory.resolve(name));
                }
            }
            Files.writeString(directory.resolve("request.json"), request.toString());
            ProcessBuilder builder = new ProcessBuilder(nodeExecutable(), directory.resolve("worker.cjs").toString())
                    .directory(directory.toFile())
                    .redirectOutput(output.toFile())
                    .redirectError(errors.toFile());
            builder.environment().remove("NODE_OPTIONS");
            builder.environment().remove("NODE_PATH");
            try {
                process = builder.start();
            } catch (IOException error) {
                throw new IOException("Cần Node.js 18+. Thêm node vào PATH hoặc đặt VNPOST_NODE_PATH tới file thực thi Node.js.", error);
            }
            while (!process.waitFor(100, TimeUnit.MILLISECONDS)) indicator.checkCanceled();
            indicator.checkCanceled();
            if (process.exitValue() != 0) {
                String message = Files.readString(errors).strip();
                throw new IOException(message.isEmpty() ? "Tiến trình Node.js thoát với mã " + process.exitValue() : message);
            }
            JsonObject result = JsonParser.parseString(Files.readString(output)).getAsJsonObject();
            if (destination != null) saveDocument(directory.resolve("document.docx"), destination, indicator);
            return result;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new ProcessCanceledException();
        } finally {
            if (process != null && process.isAlive()) {
                try {
                    process.destroyForcibly().waitFor(2, TimeUnit.SECONDS);
                } catch (InterruptedException error) {
                    Thread.currentThread().interrupt();
                }
            }
            try (var files = Files.newDirectoryStream(directory)) {
                for (Path file : files) Files.deleteIfExists(file);
            } catch (IOException error) {
                LOG.warn("Unable to clean up VNPost worker files", error);
            }
            try {
                Files.deleteIfExists(directory);
            } catch (IOException error) {
                LOG.warn("Unable to remove VNPost worker directory", error);
            }
        }
    }

    private static String nodeExecutable() {
        String configured = System.getenv("VNPOST_NODE_PATH");
        if (configured != null && !configured.isBlank()) return configured.strip();
        String programFiles = System.getenv("ProgramFiles");
        if (programFiles != null) {
            Path installed = Path.of(programFiles, "nodejs", "node.exe");
            if (Files.isRegularFile(installed)) return installed.toString();
        }
        return "node";
    }

    private static void saveDocument(Path source, Path destination, ProgressIndicator indicator) throws IOException {
        Path target = destination.toAbsolutePath();
        Path pending = Files.createTempFile(target.getParent(), ".vnpost-", ".docx");
        try {
            Files.copy(source, pending, StandardCopyOption.REPLACE_EXISTING);
            indicator.checkCanceled();
            try {
                Files.move(pending, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException error) {
                Files.move(pending, target, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(pending);
        }
    }
}
