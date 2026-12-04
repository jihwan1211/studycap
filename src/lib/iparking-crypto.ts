const LINE_WIDTH = 64;
const ZERO_IV = new Uint8Array(16);

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function wrapLines(base64: string): string {
  const lines: string[] = [];
  for (let i = 0; i < base64.length; i += LINE_WIDTH) lines.push(base64.slice(i, i + LINE_WIDTH));
  return lines.length === 1 ? `${lines[0]}\n` : lines.join("\n");
}

async function importKey(key: Uint8Array, usage: "encrypt" | "decrypt"): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", key as BufferSource, "AES-CBC", false, [usage]);
}

export async function encodeBody(plain: string, key: Uint8Array): Promise<string> {
  const cipher = await crypto.subtle.encrypt({name: "AES-CBC", iv: ZERO_IV}, await importKey(key, "encrypt"), new TextEncoder().encode(plain));
  return btoa(wrapLines(toBase64(new Uint8Array(cipher))));
}

export async function decodeBody(body: string, key: Uint8Array): Promise<string> {
  const inner = atob(body).replace(/\s+/g, "");
  const plain = await crypto.subtle.decrypt({name: "AES-CBC", iv: ZERO_IV}, await importKey(key, "decrypt"), fromBase64(inner) as BufferSource);
  return new TextDecoder().decode(plain);
}

export function extractBodyKey(bundle: string): Uint8Array {
  const candidates = [...bundle.matchAll(/atob\("([A-Za-z0-9+/=]+)"\)/g)]
    .map(match => atob(match[1]))
    .filter(text => text.length === 32);
  if (candidates.length !== 1) throw new Error(`암호화 키 후보가 ${candidates.length}개입니다`);
  return Uint8Array.from(candidates[0], char => char.charCodeAt(0));
}
