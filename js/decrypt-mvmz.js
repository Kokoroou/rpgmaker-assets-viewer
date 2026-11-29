function decryptMVMZ(buffer, hexKey) {
  const hdr = new Uint8Array(buffer, 0, 16);
  for (let i = 0; i < 16; i++)
    if (hdr[i] !== RPG_HEADER[i])
      throw new Error('Invalid header — wrong key or not an RPG Maker MV/MZ file');
  const body  = buffer.slice(16);
  const view  = new DataView(body);
  const bytes = hexKey.match(/.{2}/g);
  if (!bytes || bytes.length < 16) throw new Error('Key too short (needs 32 hex characters)');
  for (let i = 0; i < 16; i++)
    view.setUint8(i, view.getUint8(i) ^ parseInt(bytes[i], 16));
  return body;
}

// MakerLens never computes a key: it comes from the game's data/System.json, or the
// user types it. A key recovered from the files themselves (known-plaintext on the PNG
// header) was removed on purpose: see LEGAL.md.

// A key the user typed or pasted: 32 hex digits, alone or inside a pasted line such as
// "encryptionKey":"…". Returns it in lower case, or null.
function parseKeyInput(text) {
  const m = /(?:^|[^0-9a-f])([0-9a-f]{32})(?![0-9a-f])/i.exec(String(text || '').trim());
  return m ? m[1].toLowerCase() : null;
}

// Does a key the user supplied open this MV/MZ-encrypted file? Decrypts the head and
// checks that it starts like an image (or audio) file. Only checks a given key.
// true / false, or null when the bytes are not an MV/MZ-encrypted file.
function keyOpens(buffer, hexKey, isAudio) {
  if (!buffer || buffer.byteLength < 32) return null;
  const hdr = new Uint8Array(buffer, 0, 16);
  for (let i = 0; i < 16; i++) if (hdr[i] !== RPG_HEADER[i]) return null;
  const mime = sniffMime(new Uint8Array(decryptMVMZ(buffer.slice(0, 32), hexKey)));
  return mime.startsWith(isAudio ? 'audio/' : 'image/');
}
