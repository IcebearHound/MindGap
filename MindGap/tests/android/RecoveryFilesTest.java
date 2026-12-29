package cn.mindgap.study;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Random;
import java.util.UUID;
import java.util.stream.Stream;

/** Run with the normal JDK. Each case uses only synthetic content in a unique temp directory. */
public final class RecoveryFilesTest {
    interface Job { void run() throws Exception; }
    static void expectFailure(Job job) throws Exception {
        try { job.run(); } catch (IOException expected) { return; }
        throw new AssertionError("Expected an I/O failure");
    }

    static void verify(boolean ok) { if (!ok) throw new AssertionError(); }
    static String token() { return UUID.randomUUID().toString(); }
    static RecoveryFiles shelf(File dir) { return new RecoveryFiles(dir, () -> {}); }

    static void exercise(File dir) throws Exception {
        String first = token(), second = token(), third = token(), doc = token(), empty = token();
        byte[] index = {1,2,3}, note = {2,3,4}, data = new byte[RecoveryFiles.CHUNK + 9];
        new Random(20261229).nextBytes(data);
        int cut = RecoveryFiles.CHUNK;
        byte[] firstPart = Arrays.copyOf(data, cut), lastPart = Arrays.copyOfRange(data, cut, data.length);
        RecoveryFiles a = shelf(dir);
        verify(a.open() == null);
        expectFailure(() -> a.begin("", "../current", 1, 0, 1));
        a.begin("", first, 1, 2, 3);
        expectFailure(() -> a.append(first, "../escape", 3, 0, index));
        expectFailure(() -> a.append(second, first, 3, 0, index));
        a.append(first, first, 3, 0, index);
        a.append(first, doc, data.length, 0, firstPart);
        expectFailure(() -> a.append(first, doc, data.length, 2, lastPart));
        expectFailure(() -> a.publish(first));
        a.append(first, doc, data.length, cut, lastPart);
        expectFailure(() -> a.publish(first));
        a.append(first, empty, 0, 0, new byte[0]);
        verify(a.publish(first).bytes == 3 + data.length);
        expectFailure(() -> a.begin("", second, 2, 2, 2));
        a.begin(first, second, 2, 2, 2);
        a.append(second, second, 3, 0, note);
        String another = token();
        a.append(second, another, data.length, 0, firstPart);
        a.close(); // process stops before publication

        RecoveryFiles b = shelf(dir);
        RecoveryFiles.Head original = b.open();
        verify(original.id.equals(first) && original.revision == 1 && original.lessons == 2);
        verify(original.expected == 3 && original.indexSize() == 3);
        verify(!new File(dir, another + ".part").exists());
        verify(Arrays.equals(index, b.read(first, first, 3, 0)));
        verify(Arrays.equals(firstPart, b.read(first, doc, data.length, 0)));
        verify(Arrays.equals(lastPart, b.read(first, doc, data.length, cut)));
        verify(b.read(first, empty, 0, 0).length == 0);
        expectFailure(() -> b.read(second, first, 3, 0));
        expectFailure(() -> b.read(first, doc, data.length, cut));
        expectFailure(() -> b.read(first, first, 2, 0));
        expectFailure(() -> b.read(first, "../current", 3, 0));
        b.begin(first, second, 2, 2, 2);
        verify(!b.keep(second, another, 1));
        expectFailure(() -> b.keep(second, doc, data.length - 1));
        verify(b.keep(second, doc, data.length));
        expectFailure(() -> b.keep(second, doc, data.length));
        expectFailure(() -> b.append(second, empty, 0, 0, new byte[0]));
        b.append(second, second, 3, 0, note);
        b.publish(second);
        verify(!new File(dir, first + ".part").exists() && !new File(dir, empty + ".part").exists());
        verify(Arrays.equals(note, b.read(second, second, 3, 0)));
        b.begin(second, third, 3, 2, 1);
        b.append(third, third, 3, 0, index);
        b.cancel(third);
        verify(!new File(dir, third + ".part").exists());
        verify(b.open().id.equals(second));

        // Both same-length corruption and truncation must stop restoration.
        File asset = new File(dir, doc + ".part");
        data[cut + 1] ^= 1;
        Files.write(asset.toPath(), data);
        b.read(second, doc, data.length, 0);
        expectFailure(() -> b.read(second, doc, data.length, cut));
        Files.write(asset.toPath(), firstPart);
        expectFailure(b::open);
        verify(asset.isFile());
        File head = new File(dir, "current");
        byte[] bytes = Files.readAllBytes(head.toPath());
        bytes[34] ^= 1;
        Files.write(head.toPath(), bytes);
        expectFailure(b::open);
        verify(head.isFile());
        b.clear();
        verify(b.open() == null && dir.list().length == 0);
    }

    public static void main(String[] args) throws Exception {
        File dir = Files.createTempDirectory("mindgap-recovery-test-").toFile();
        try {
            exercise(dir);
            System.out.println("Android recovery storage OK: atomic publish, restart, reuse, delete, corruption, purge");
        } finally {
            try (Stream<java.nio.file.Path> items = Files.list(dir.toPath())) {
                for (Object item : items.toArray()) Files.delete((java.nio.file.Path)item);
            }
            Files.delete(dir.toPath());
        }
    }
}
