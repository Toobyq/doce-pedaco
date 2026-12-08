// Web Push sem bibliotecas: só WebCrypto (funciona no Deno da nuvem e no Node).
// Padrões: RFC 8291 (criptografia aes128gcm) e RFC 8292 (VAPID).

export type Inscricao = { endpoint: string; p256dh: string; auth: string };
export type Vapid = { publica: string; privada: string; assunto: string };

const te = new TextEncoder();
export function b64u(bytes: Uint8Array): string {
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function deB64u(s: string): Uint8Array {
  const p = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - s.length % 4) % 4);
  return Uint8Array.from(atob(p), (c) => c.charCodeAt(0));
}
const juntar = (...partes: Uint8Array[]) => {
  const r = new Uint8Array(partes.reduce((n, p) => n + p.length, 0)); let i = 0;
  for (const p of partes) { r.set(p, i); i += p.length; } return r;
};

async function hkdf(sal: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: sal, info }, k, bytes * 8));
}

/** criptografa a mensagem para a inscrição (corpo aes128gcm, um registro só) */
export async function criptografar(insc: Inscricao, texto: string): Promise<Uint8Array> {
  const uaPub = deB64u(insc.p256dh), segredo = deB64u(insc.auth);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(segredo, ecdh, juntar(te.encode("WebPush: info\0"), uaPub, asPub), 32);
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(sal, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(sal, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const chave = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const claro = juntar(te.encode(texto), new Uint8Array([2])); // 0x02 = último registro
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, chave, claro));
  const rs = new Uint8Array(4); new DataView(rs.buffer).setUint32(0, 4096);
  return juntar(sal, rs, new Uint8Array([asPub.length]), asPub, cifrado);
}

/** assinatura VAPID (JWT ES256) para o servidor de push daquela inscrição */
export async function vapidCabecalho(endpoint: string, v: Vapid): Promise<string> {
  const pub = deB64u(v.publica);
  const jwk = { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: v.privada, ext: true };
  const k = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const cab = b64u(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const corpo = b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: v.assunto })));
  const ass = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k, te.encode(`${cab}.${corpo}`)));
  return `vapid t=${cab}.${corpo}.${b64u(ass)}, k=${v.publica}`;
}

/** envia; devolve o status HTTP do servidor de push (201 = entregue; 404/410 = inscrição morreu) */
export async function enviar(insc: Inscricao, mensagem: unknown, v: Vapid, ttl = 600): Promise<number> {
  const corpo = await criptografar(insc, JSON.stringify(mensagem));
  const r = await fetch(insc.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidCabecalho(insc.endpoint, v),
      "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
      TTL: String(ttl), Urgency: "high",
    },
    body: corpo,
  });
  if (r.status >= 400) console.error("[avisos] push recusado:", r.status, (await r.text()).slice(0, 200));
  return r.status;
}
