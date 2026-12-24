// Xiaomi Smart Laser Measure (hoto.etool.mf01) over Web Bluetooth.
// Protocol code from github.com/BoussonKarel/xiaomi-laser-measure (docs/index.html).
const Laser = (() => {
let device = null, state = 'off', say = () => {}, wake = null, run = 0;
const api = { onreading: () => {}, onstate: () => {}, onsay: () => {} };
say = t => api.onsay(t);
const set = s => { state = s; api.onstate(s); };
const KEY = 'crooked-room-laser';
// Also accept the token that Room Mapper saved, when both apps live at the same address.
function token() {
  for (const k of [KEY, 'roomMapper.settings']) try { const t = JSON.parse(localStorage.getItem(k))?.token?.trim().toLowerCase(); if (/^[0-9a-f]{24}$/.test(t)) return t; } catch {}
  return null;
}
const keep = t => { try { localStorage.setItem(KEY, JSON.stringify({ token: t })); } catch {} };
const forget = () => { try { localStorage.removeItem(KEY); } catch {} };
function supported() {
  if (!navigator.bluetooth) return false;
  const rules = document.permissionsPolicy || document.featurePolicy;
  return rules?.allowsFeature ? rules.allowsFeature('bluetooth') : self === top;
}

const u16 = x => `0000${x.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;
const UPNP = u16(0x10), AVDTP = u16(0x19), DATA = u16(0xfea8);
const hex = h => new Uint8Array(h.match(/../g).map(b => parseInt(b, 16)));
const tohex = a => [...a].map(b => b.toString(16).padStart(2, '0')).join('');
const cat = (...a) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const CMD_LOGIN = hex('24000000'), RCV_RDY = hex('00000101'), RCV_OK = hex('00000100'), LOGIN_OK = hex('21000000');
const CMD_GET_INFO = hex('a2000000'), CMD_SET_KEY = hex('15000000'), CMD_AUTH = hex('13000000'), REGISTER_OK = hex('11000000');

class Queue {
  constructor(){ this.items = []; this.waiters = []; }
  push(v){ const w = this.waiters.shift(); w ? w(v) : this.items.push(v); }
  get(ms = 5000){
    if (this.items.length) return Promise.resolve(this.items.shift());
    return new Promise((res, rej) => {
      const w = v => { clearTimeout(t); res(v); };
      const t = setTimeout(() => { this.waiters = this.waiters.filter(x => x !== w); rej(new Error('timed out waiting for the laser')); }, ms);
      this.waiters.push(w);
    });
  }
}
async function hmac(key, data){
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}
async function hkdf(ikm, salt, info, len){
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: new TextEncoder().encode(info) }, k, len * 8));
}
// AES-CCM built from WebCrypto AES-CTR + AES-CBC (CBC-MAC), since WebCrypto has no CCM.
async function ccmKeys(key){
  return {
    ctr: await crypto.subtle.importKey('raw', key, 'AES-CTR', false, ['encrypt']),
    cbc: await crypto.subtle.importKey('raw', key, 'AES-CBC', false, ['encrypt']),
  };
}
const ccmCtr = (nonce, i) => { const L = 15 - nonce.length, b = new Uint8Array(16); b[0] = L - 1; b.set(nonce, 1); for (let k = 0; k < L; k++) b[15 - k] = (i >> (8 * k)) & 255; return b; };
const ctrRun = async (keys, nonce, i, data) => new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CTR', counter: ccmCtr(nonce, i), length: (15 - nonce.length) * 8 }, keys.ctr, data));
async function ccmTag(keys, nonce, pt, aad, tagLen){
  const L = 15 - nonce.length;
  const b0 = new Uint8Array(16); b0[0] = (aad.length ? 0x40 : 0) | (((tagLen - 2) / 2) << 3) | (L - 1); b0.set(nonce, 1);
  for (let k = 0; k < L; k++) b0[15 - k] = (pt.length >> (8 * k)) & 255;
  const pad = a => { const o = new Uint8Array(Math.ceil(a.length / 16) * 16); o.set(a); return o; };
  const a = aad.length ? pad(cat(new Uint8Array([aad.length >> 8, aad.length & 255]), aad)) : new Uint8Array(0);
  const blocks = cat(b0, a, pad(pt));
  const cbc = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: new Uint8Array(16) }, keys.cbc, blocks));
  const s0 = await ctrRun(keys, nonce, 0, new Uint8Array(16));
  return cbc.slice(blocks.length - 16, blocks.length - 16 + tagLen).map((b, i) => b ^ s0[i]);
}
async function ccmEncrypt(keys, nonce, pt, aad = new Uint8Array(0), tagLen = 4){
  return cat(await ctrRun(keys, nonce, 1, pt), await ccmTag(keys, nonce, pt, aad, tagLen));
}
// Returns null on a bad tag.
async function ccmDecrypt(keys, nonce, data, tagLen = 4, aad = new Uint8Array(0)){
  const ct = data.slice(0, data.length - tagLen), tag = data.slice(data.length - tagLen);
  const pt = await ctrRun(keys, nonce, 1, ct);
  return eq(await ccmTag(keys, nonce, pt, aad, tagLen), tag) ? pt : null;
}
function decodeMeasurement(pt){
  // [seq] 03 00 04 04 [distance mm, big-endian]
  if (pt.length >= 6 && pt[1] === 3 && pt[2] === 0 && pt[3] === 4 && pt[4] === 4) return pt.slice(5).reduce((v, b) => v * 256 + b, 0);
  return null;
}

// GATT link + MiBLE parcel transport (port of milogin.Mi)
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Connect and fetch the Xiaomi FE95 service. Retries, because the link often drops right after connecting.
async function gattConnect(dev, tries = 4){
  for (let attempt = 1; ; attempt++) {
    try {
      if (!dev.gatt.connected) await dev.gatt.connect();
      const svc = await dev.gatt.getPrimaryService(0xfe95);
      const chars = {};
      for (const c of await svc.getCharacteristics()) chars[c.uuid] = c;
      
      return chars;
    } catch (e) {
      
      if (attempt >= tries) throw new Error('Couldn’t stay connected. Keep the laser close and make sure nothing else is connected to it.');
      say(`Connection dropped. Trying again (${attempt + 1} of ${tries}).`);
      await sleep(800 * attempt);
    }
  }
}
// Look for a characteristic in any service this page may access (done after login, so the laser doesn't time out).
async function findChar(dev, uuid){
  for (const s of await dev.gatt.getPrimaryServices()) {
    const cs = await s.getCharacteristics().catch(() => []);
    
    const c = cs.find(c => c.uuid === uuid);
    if (c) return c;
  }
  throw new Error('This laser doesn’t offer its readings the way we expect.');
}
async function listenChar(c, fn){
  if (c._rmHandler) c.removeEventListener('characteristicvaluechanged', c._rmHandler);
  c._rmHandler = e => { const v = e.target.value; fn(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice()); };
  c.addEventListener('characteristicvaluechanged', c._rmHandler);
  await c.startNotifications();
}
async function openLink(dev){
  
  const chars = await gattConnect(dev);
  const missing = [UPNP, AVDTP].filter(u => !chars[u]);
  if (missing.length) throw new Error('That doesn’t look like the Xiaomi laser.');
  const qU = new Queue(), qA = new Queue();
  const w = async (uuid, data) => {
    const c = chars[uuid];
    if (c.properties.writeWithoutResponse && c.writeValueWithoutResponse) await c.writeValueWithoutResponse(data);
    else await c.writeValue(data);
  };
  await listenChar(chars[UPNP], d => qU.push(d));
  await listenChar(chars[AVDTP], d => qA.push(d));
  const dataChar = chars[DATA] || null;
  const link = {
    w, qU, qA, dataChar,
    async sendParcel(typ, payload, t = 5000){
      const n = Math.ceil(payload.length / 18);
      await w(AVDTP, new Uint8Array([0, 0, 0, typ, n & 255, n >> 8]));
      const r = await qA.get(t); if (!eq(r, RCV_RDY)) throw new Error('expected RCV_RDY, got ' + tohex(r));
      for (let i = 0; i < n; i++) await w(AVDTP, cat(new Uint8Array([(i + 1) & 255, (i + 1) >> 8]), payload.slice(i * 18, i * 18 + 18)));
      const r2 = await qA.get(t); if (!eq(r2, RCV_OK)) throw new Error('expected RCV_OK, got ' + tohex(r2));
    },
    async recvParcel(){
      const a = await qA.get();
      if (a[0] || a[1] || a[2]) throw new Error('expected parcel announcement, got ' + tohex(a));
      const n = a[4] | (a[5] << 8);
      await w(AVDTP, RCV_RDY);
      const parts = [];
      for (let i = 0; i < n; i++) parts.push((await qA.get()).slice(2));
      await w(AVDTP, RCV_OK);
      return { typ: a[3], data: cat(...parts) };
    },
  };
  return link;
}

// Login with a token (port of milogin.Mi.login). Returns the session keys.
async function miLogin(link, token){
  const rand = crypto.getRandomValues(new Uint8Array(16));
  await link.w(UPNP, CMD_LOGIN);
  await link.sendParcel(0x0b, rand);
  const remoteKey = (await link.recvParcel()).data;
  const remoteInfo = (await link.recvParcel()).data;
  const salt = cat(rand, remoteKey);
  const d = await hkdf(hex(token), salt, 'mible-login-info', 64);
  const devKey = d.slice(0, 16), appKey = d.slice(16, 32), devIv = d.slice(32, 36);
  if (!eq(await hmac(devKey, cat(remoteKey, rand)), remoteInfo)) throw new Error('TOKEN');
  await link.sendParcel(0x0a, await hmac(appKey, salt));
  const r = await link.qU.get(10000);
  if (!eq(r, LOGIN_OK)) throw new Error('TOKEN');
  return { devIv, keys: await ccmKeys(devKey) };
}

// Register a reset laser and create a new token (port of mipair.py).
async function miPair(link){
  // 1. device info (DID)
  await link.w(UPNP, CMD_GET_INFO);
  const info = (await link.recvParcel()).data;
  const did = info.slice(4);
  
  if (did.length !== 20) throw new Error(`unexpected device ID length ${did.length}`);
  // 2. send our P-256 public key
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)).slice(1);
  await link.w(UPNP, CMD_SET_KEY);
  say('Pairing. Press the laser’s button if it beeps or shows anything.');
  try { await link.sendParcel(0x03, pub, 30000); }
  catch (e) {
    if (/timed out/.test(e.message)) throw new Error('RESET');
    throw e;
  }
  // 3. device public key -> shared secret -> token
  const remote = (await link.recvParcel()).data;
  const rpub = await crypto.subtle.importKey('raw', cat(new Uint8Array([4]), remote), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: rpub }, kp.privateKey, 256));
  const d = await hkdf(shared, new Uint8Array(0), 'mible-setup-info', 64);
  const token = d.slice(0, 12), bindKey = d.slice(12, 28), a = d.slice(28, 44);
  // 4. send the device ID back, encrypted
  const nonce = new Uint8Array([...Array(12).keys()].map(i => 16 + i));
  await link.sendParcel(0x00, await ccmEncrypt(await ccmKeys(a), nonce, did, new TextEncoder().encode('devID')));
  // 5. confirm
  await link.w(UPNP, CMD_AUTH);
  const r = await link.qU.get(10000);
  if (!eq(r, REGISTER_OK)) throw new Error('register failed: ' + tohex(r));
  
  return { token: tohex(token), bindKey: tohex(bindKey), did: new TextDecoder().decode(did).replace(/^\0+|\0+$/g, '') };
}


async function pick() {
  // The readings live in a vendor service, and the browser only shows services named up front.
  const optionalServices = Array.from({ length: 0x200 }, (_, i) => 0xfe00 + i).filter(u => u !== 0xfffd);
  if (device?.gatt?.connected) device.gatt.disconnect();
  const d = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices });
  if (!d._watched) { d._watched = true; d.addEventListener('gattserverdisconnected', () => { if (d === device && state === 'on') set('lost'); }); }
  return device = d;
}
async function session(dev, tok, mine) {
  say('Logging in.');
  const link = await openLink(dev), s = await miLogin(link, tok), data = link.dataChar || await findChar(dev, DATA);
  await listenChar(data, async d => {
    const nonce = cat(s.devIv, new Uint8Array(4), new Uint8Array([d[0], d[1], 0, 0])), pt = await ccmDecrypt(s.keys, nonce, d.slice(2)), mm = pt && decodeMeasurement(pt);
    if (mm != null && mine === run) api.onreading(mm);
  });
  if (mine !== run) return dev.gatt.disconnect();
  if (!dev.gatt.connected) throw new Error('The laser disconnected. Try again.');
  set('on'); stayAwake();
}
// Phones would otherwise switch off between walls and drop the connection.
async function stayAwake() { try { if (state === 'on' && document.visibilityState === 'visible') wake = await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', stayAwake);

const WORDS = { TOKEN: 'The laser didn’t accept the saved pairing. It was probably paired with something else since.', RESET: 'The laser didn’t answer. It’s probably still paired with something: reset it, turn its Bluetooth on and try again.' };
// Must start from a tap: the browser shows its own list of devices.
async function connect({ pair = false, again = false } = {}) {
  const mine = ++run; set('busy');
  try {
    let dev = again && device; if (!dev) { say('Choose the laser in the list. Its name starts with “xi”.'); dev = await pick(); }
    say('Connecting.');
    if (pair) {
      const got = await miPair(await openLink(dev)); keep(got.token);
      say('Paired. Connecting again.'); if (dev.gatt.connected) dev.gatt.disconnect();
      await sleep(api.settle ?? 3000); // the laser drops the link after pairing
    }
    await session(dev, token(), mine);
  } catch (e) {
    if (mine !== run) return;
    if (device?.gatt?.connected) device.gatt.disconnect();
    set('off'); throw Object.assign(new Error(WORDS[e.message] || (e.name === 'NotFoundError' ? '' : /timed out/.test(e.message) ? 'The laser stopped answering. Turn its Bluetooth on again and retry.' : e.name === 'NetworkError' ? 'Couldn’t reach the laser. Turn its Bluetooth on and keep it close.' : e.message)), { badToken: e.message === 'TOKEN' });
  }
}
function stop() { run++; state = 'off'; if (device?.gatt?.connected) device.gatt.disconnect(); wake?.release?.().catch(() => {}); wake = null; api.onstate('off'); }
Object.defineProperty(api, 'state', { get: () => state }); // a live value, so no Object.assign here
return Object.assign(api, { supported, token, keep, forget, connect, stop });
})();
