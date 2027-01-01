package app.dafare.pdf;

import android.os.ParcelFileDescriptor;
import com.tom_roush.pdfbox.io.RandomAccessRead;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;

/** PDFBox legge il file sul posto, a blocchi: un PDF grande non passa dalla memoria e non si copia. */
final class Reader implements RandomAccessRead {

    private final FileInputStream in;
    private final FileChannel ch;
    private final long size;
    private final byte[] buf = new byte[1 << 15];
    private long at = 0, start = 0;
    private int have = 0;
    private boolean closed;

    Reader(ParcelFileDescriptor p) throws IOException {
        in = new ParcelFileDescriptor.AutoCloseInputStream(p);
        ch = in.getChannel();
        size = ch.size();
    }

    private boolean fill() throws IOException {
        if (at >= start && at < start + have) return true;
        if (at >= size) return false;
        start = at;
        have = 0;
        ByteBuffer b = ByteBuffer.wrap(buf);
        while (b.hasRemaining()) {
            int n = ch.read(b, start + have);
            if (n <= 0) break;
            have += n;
        }
        return have > 0;
    }

    @Override
    public int read() throws IOException {
        return fill() ? buf[(int) (at++ - start)] & 255 : -1;
    }

    @Override
    public int read(byte[] b) throws IOException {
        return read(b, 0, b.length);
    }

    @Override
    public int read(byte[] b, int off, int len) throws IOException {
        if (len == 0) return 0;
        if (!fill()) return -1;
        int n = (int) Math.min(len, start + have - at);
        System.arraycopy(buf, (int) (at - start), b, off, n);
        at += n;
        return n;
    }

    @Override
    public long getPosition() {
        return at;
    }

    @Override
    public void seek(long p) {
        at = Math.max(0, p);
    }

    @Override
    public long length() {
        return size;
    }

    @Override
    public boolean isClosed() {
        return closed;
    }

    @Override
    public int peek() throws IOException {
        int c = read();
        if (c >= 0) at--;
        return c;
    }

    @Override
    public void rewind(int n) {
        at -= n;
    }

    @Override
    public byte[] readFully(int n) throws IOException {
        byte[] b = new byte[n];
        for (int i = 0, k; i < n; i += k) if ((k = read(b, i, n - i)) < 0) throw new EOFException();
        return b;
    }

    @Override
    public boolean isEOF() {
        return at >= size;
    }

    @Override
    public int available() {
        return (int) Math.min(Integer.MAX_VALUE, Math.max(0, size - at));
    }

    @Override
    public void close() throws IOException {
        closed = true;
        in.close();
    }
}
