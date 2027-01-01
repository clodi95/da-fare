export function decode(buffer, cut = false) {
  const b = new Uint8Array(buffer);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  // stream: il testo può essere tagliato a metà di una lettera.
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b, { stream: cut }); } catch { return new TextDecoder('windows-1252').decode(b); }
}
