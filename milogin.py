"""Xiaomi MiBLE 'login' (token-based) for already-bound devices, plus raw logging.

Usage: python milogin.py [seconds_to_listen]
"""
import asyncio, json, os, sys, time, hmac, hashlib
from pathlib import Path
from bleak import BleakClient
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives import hashes

KEYS = json.loads((Path(__file__).parent / "laser_keys.json").read_text())
MAC = KEYS["mac"]
TOKEN = bytes.fromhex(KEYS["token"])

def u(x): return f"{x:08x}-0000-1000-8000-00805f9b34fb"
UPNP, AVDTP = u(0x10), u(0x19)

CMD_LOGIN = bytes.fromhex("24000000")
RCV_RDY = bytes.fromhex("00000101")
RCV_OK = bytes.fromhex("00000100")
LOGIN_OK = bytes.fromhex("21000000")

T0 = time.time()
def log(*a): print(f"{time.time()-T0:6.2f}s", *a, flush=True)

class Mi:
    def __init__(self, c):
        self.c = c
        self.q = {UPNP: asyncio.Queue(), AVDTP: asyncio.Queue()}
        self.other = []  # callbacks for other chars

    def cb(self, uuid):
        def f(_, d):
            d = bytes(d)
            log(f"<- {uuid[4:8]} {d.hex()}")
            if uuid in self.q:
                self.q[uuid].put_nowait(d)
        return f

    async def get(self, uuid, t=5):
        return await asyncio.wait_for(self.q[uuid].get(), t)

    async def w(self, uuid, data, resp=False):
        log(f"-> {uuid[4:8]} {data.hex()}")
        await self.c.write_gatt_char(uuid, data, response=resp)

    async def send_parcel(self, typ, payload, t=5):
        chunks = [payload[i:i+18] for i in range(0, len(payload), 18)]
        await self.w(AVDTP, bytes([0, 0, 0, typ]) + len(chunks).to_bytes(2, "little"))
        r = await self.get(AVDTP, t)
        assert r == RCV_RDY, f"expected RCV_RDY, got {r.hex()}"
        for i, ch in enumerate(chunks, 1):
            await self.w(AVDTP, i.to_bytes(2, "little") + ch)
        r = await self.get(AVDTP)
        assert r == RCV_OK, f"expected RCV_OK, got {r.hex()}"

    async def recv_parcel(self):
        a = await self.get(AVDTP)
        assert a[:3] == b"\0\0\0", f"expected announcement, got {a.hex()}"
        typ, n = a[3], int.from_bytes(a[4:6], "little")
        await self.w(AVDTP, RCV_RDY)
        buf = b""
        for _ in range(n):
            f = await self.get(AVDTP)
            buf += f[2:]
        await self.w(AVDTP, RCV_OK)
        return typ, buf

    async def login(self):
        rand_key = os.urandom(16)
        await self.w(UPNP, CMD_LOGIN)
        await self.send_parcel(0x0B, rand_key)
        typ, remote_key = await self.recv_parcel()
        log("remote key type", hex(typ), remote_key.hex())
        typ, remote_info = await self.recv_parcel()
        log("remote info type", hex(typ), remote_info.hex())
        salt = rand_key + remote_key
        d = HKDF(hashes.SHA256(), 64, salt, b"mible-login-info").derive(TOKEN)
        self.dev_key, self.app_key, self.dev_iv, self.app_iv = d[:16], d[16:32], d[32:36], d[36:40]
        expect = hmac.new(self.dev_key, remote_key + rand_key, hashlib.sha256).digest()
        log("device proof OK" if expect == remote_info else "device proof MISMATCH (wrong token?)")
        info = hmac.new(self.app_key, salt, hashlib.sha256).digest()
        await self.send_parcel(0x0A, info)
        r = await self.get(UPNP, 10)
        log("LOGIN OK" if r == LOGIN_OK else f"login result {r.hex()}")
        return r == LOGIN_OK

async def main():
    secs = float(sys.argv[1]) if len(sys.argv) > 1 else 30
    async with BleakClient(MAC, timeout=20) as c:
        log("connected")
        mi = Mi(c)
        for s in c.services:
            for ch in s.characteristics:
                if {"notify", "indicate"} & set(ch.properties):
                    try:
                        await c.start_notify(ch, mi.cb(ch.uuid))
                    except Exception as e:
                        log("skip notify", ch.uuid[4:8], e)
        ok = await mi.login()
        if ok:
            keys = {k: getattr(mi, k).hex() for k in ("dev_key", "app_key", "dev_iv", "app_iv")}
            (Path(__file__).parent / "session_keys.json").write_text(json.dumps(keys))
        log(f"listening {secs}s ...")
        await asyncio.sleep(secs)

if __name__ == "__main__":
    asyncio.run(main())
