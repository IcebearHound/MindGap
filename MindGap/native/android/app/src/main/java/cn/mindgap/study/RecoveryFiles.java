package cn.mindgap.study;

import java.io.*;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import java.util.regex.Pattern;

/**
 * One committed snapshot outside the WebView profile. Only accessed on the
 * recovery worker. The head contains opaque slots, sizes and digests, never
 * paths from the browser. Nothing in a pending write is readable as a copy.
 */
final class RecoveryFiles {
    static final int CHUNK = 192 * 1024;
    private static final int MAGIC = 0x4d475201; // MGR, format 1
    private static final int MAX_SLOTS = 100001;
    private static final long RESERVE = 32L << 20;
    private static final Pattern SLOT = Pattern.compile("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}");

    private static void check(boolean valid) throws IOException {
        if (!valid) throw new IOException("Invalid recovery snapshot");
    }
    private static MessageDigest hash() {
        try { return MessageDigest.getInstance("SHA-256"); }
        catch (NoSuchAlgorithmException e) { throw new AssertionError(e); }
    }
    private static final class Entry {
        final long size;
        final byte[] digest;
        Entry(long size, byte[] digest) { this.size = size; this.digest = digest; }
    }
    static final class Head {
        final String id;
        final long revision, at;
        final int lessons, expected;
        final Map<String,Entry> entries = new LinkedHashMap<>();
        long bytes;

        Head(String id, long revision, long at, int lessons, int expected) throws IOException {
            check(SLOT.matcher(id).matches() && revision > 0 && at >= 0 && lessons >= 0
                && expected > 0 && expected <= MAX_SLOTS);
            this.id = id;
            this.revision = revision;
            this.at = at;
            this.lessons = lessons;
            this.expected = expected;
        }
        void add(String slot, Entry item) throws IOException {
            check(entries.size() < expected && !entries.containsKey(slot) && item != null
                && item.size >= 0 && item.size <= Long.MAX_VALUE - bytes);
            entries.put(slot, item);
            bytes += item.size;
        }
        long indexSize() { return entries.get(id).size; }
    }

    private final File dir, head, draft;
    private final Runnable syncDirectory;
    private Head active, pending;
    private String writing, reading;
    private FileOutputStream out;
    private FileInputStream in;
    private MessageDigest outHash, inHash;
    private long length, written, read;

    RecoveryFiles(File dir, Runnable syncDirectory) {
        this.dir = dir;
        this.syncDirectory = syncDirectory;
        head = new File(dir, "current");
        draft = new File(dir, "pending");
    }

    private File file(String slot) throws IOException {
        check(SLOT.matcher(slot).matches());
        return new File(dir, slot + ".part");
    }

    // A malformed head is never treated as a first launch or auto-replaced.
    Head open() throws IOException {
        close();
        active = null;
        if (!dir.exists()) return null;
        check(dir.isDirectory());
        if (head.exists()) {
            check(head.length() >= 32 && head.length() <= 16L << 20);
            byte[] bytes = new byte[(int)head.length() - 32], digest = new byte[32];
            try (DataInputStream src = new DataInputStream(new FileInputStream(head))) {
                src.readFully(bytes);
                src.readFully(digest);
                check(src.read() == -1 && MessageDigest.isEqual(hash().digest(bytes), digest));
            }
            DataInputStream src = new DataInputStream(new ByteArrayInputStream(bytes));
            check(src.readInt() == MAGIC);
            Head found = new Head(src.readUTF(), src.readLong(), src.readLong(), src.readInt(), src.readInt());
            for (int i = 0; i < found.expected; i++) {
                String slot = src.readUTF();
                long size = src.readLong();
                File f = file(slot);
                check(f.isFile() && f.length() == size);
                byte[] sha = new byte[32];
                src.readFully(sha);
                found.add(slot, new Entry(size, sha));
            }
            check(src.read() == -1 && found.entries.containsKey(found.id));
            active = found;
        }
        prune();
        return active;
    }

    private void prune() throws IOException {
        File[] items = dir.listFiles();
        check(items != null);
        boolean done = true;
        for (File f : items) {
            String name = f.getName();
            if (name.equals("current")) continue;
            if (name.endsWith(".part") && active != null
                && active.entries.containsKey(name.substring(0, name.length() - 5))) continue;
            if (!f.delete() && f.exists()) done = false;
        }
        check(done);
    }

    void begin(String base, String id, long revision, int lessons, int count) throws IOException {
        check(pending == null && (active == null ? base.isEmpty() : active.id.equals(base))
            && (active == null || !active.entries.containsKey(id)));
        check(dir.isDirectory() || dir.mkdirs());
        pending = new Head(id, revision, System.currentTimeMillis(), lessons, count);
    }

    private void ticket(String id) throws IOException {
        check(pending != null && pending.id.equals(id));
    }

    // A slot is reused only while the corresponding IDB blob is unchanged.
    boolean keep(String id, String slot, long size) throws IOException {
        ticket(id);
        check(!id.equals(slot) && (active == null || !active.id.equals(slot)));
        Entry item = active == null ? null : active.entries.get(slot);
        if (item == null) return false;
        check(size == item.size && file(slot).isFile() && file(slot).length() == size);
        pending.add(slot, item);
        return true;
    }

    void append(String id, String slot, long size, long offset, byte[] bytes) throws IOException {
        ticket(id);
        check(bytes.length <= CHUNK && (bytes.length > 0 || size == 0));
        if (out == null) {
            check(offset == 0 && size >= 0 && size <= dir.getUsableSpace() - RESERVE
                && !pending.entries.containsKey(slot) && file(slot).createNewFile());
            writing = slot;
            out = new FileOutputStream(file(slot));
            outHash = hash();
            length = size;
            written = 0;
        }
        check(writing.equals(slot) && length == size && written == offset && bytes.length <= length - written);
        out.write(bytes);
        outHash.update(bytes);
        written += bytes.length;
        if (written == length) {
            out.getFD().sync();
            out.close();
            out = null;
            pending.add(slot, new Entry(length, outHash.digest()));
            writing = null;
        }
    }

    Head publish(String id) throws IOException {
        ticket(id);
        check(out == null && pending.entries.size() == pending.expected && pending.entries.containsKey(id));
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        DataOutputStream dst = new DataOutputStream(buffer);
        dst.writeInt(MAGIC);
        dst.writeUTF(id);
        dst.writeLong(pending.revision);
        dst.writeLong(pending.at);
        dst.writeInt(pending.lessons);
        dst.writeInt(pending.expected);
        for (Map.Entry<String,Entry> kv : pending.entries.entrySet()) {
            dst.writeUTF(kv.getKey());
            dst.writeLong(kv.getValue().size);
            dst.write(kv.getValue().digest);
        }
        byte[] bytes = buffer.toByteArray();
        try (FileOutputStream temp = new FileOutputStream(draft)) {
            temp.write(bytes);
            temp.write(hash().digest(bytes));
            temp.getFD().sync();
        }
        syncDirectory.run();
        Files.move(draft.toPath(), head.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        active = pending;
        pending = null;
        syncDirectory.run();
        prune();
        return active;
    }

    byte[] read(String id, String slot, long size, long offset) throws IOException {
        check(active != null && active.id.equals(id));
        Entry item = active.entries.get(slot);
        check(item != null && size == item.size && offset >= 0 && offset <= size);
        if (offset == 0) {
            endRead();
            in = new FileInputStream(file(slot));
            inHash = hash();
            reading = slot;
            read = 0;
        }
        check(in != null && reading.equals(slot) && read == offset);
        byte[] bytes = new byte[(int)Math.min(CHUNK, size - read)];
        new DataInputStream(in).readFully(bytes);
        inHash.update(bytes);
        read += bytes.length;
        if (read == size) {
            boolean complete = in.read() == -1 && MessageDigest.isEqual(inHash.digest(), item.digest);
            endRead();
            check(complete);
        }
        return bytes;
    }

    private void endRead() {
        if (in != null) try { in.close(); } catch (IOException ignored) {}
        in = null;
    }

    void close() {
        endRead();
        if (out != null) try { out.close(); } catch (IOException ignored) {}
        out = null;
        pending = null;
    }

    void cancel(String id) throws IOException {
        if (active != null && active.id.equals(id)) endRead();
        if (pending == null || !pending.id.equals(id)) return;
        close();
        prune();
    }

    void clear() throws IOException {
        close();
        active = null;
        if (!dir.exists()) return;
        check(!head.exists() || head.delete());
        prune();
        syncDirectory.run();
    }
}
