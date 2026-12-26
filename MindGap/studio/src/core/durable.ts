// A picker may supply a File backed by a temporary content:// grant. On some
// WebViews storing that File directly yields a zero-byte entry when re-opened.
// Stream into a browser-owned Blob *before* writing the transaction. The
// filename is kept separately in the attachment descriptor.
export async function durableBlob(input: Blob) {
  if (!(input instanceof File)) return input;
  const copy =
    input.size <= 4 * 1024 * 1024
      ? new Blob([await input.arrayBuffer()], { type: input.type })
      : await new Response(input.stream(), {
          headers: { 'Content-Type': input.type || 'application/octet-stream' },
        }).blob();
  if (copy.size !== input.size) throw Error('未能完整复制所选文件，请重新选择原件。');
  return copy;
}
