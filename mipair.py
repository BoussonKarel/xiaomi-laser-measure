"""Pair (register) a reset Xiaomi MiBLE device without Xiaomi Home.

Follows the 'standard auth' registration used by dnandha/miauth:
ECDH P-256 key exchange -> HKDF(info="mible-setup-info") -> token.
Writes the new token into laser_keys.json (old file backed up first).
"""
import asyncio, json, shutil, time
from pathlib import Path
from bleak import BleakClient, BleakScanner
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESCCM
from milogin import Mi, MAC, UPNP, AVDTP, log

HERE = Path(__file__).parent
CMD_GET_INFO = bytes.fromhex("a2000000")
CMD_SET_KEY = bytes.fromhex("15000000")
CMD_AUTH = bytes.fromhex("13000000")
REGISTER_OK = bytes.fromhex("11000000")


async def main():
    print("Waiting for the laser...", flush=True)
    dev = None
    while dev is None:
        dev = await BleakScanner.find_device_by_address(MAC, timeout=10)
    async with BleakClient(dev, timeout=20) as c:
        log("connected")
        mi = Mi(c)
        await c.start_notify(UPNP, mi.cb(UPNP))
        await c.start_notify(AVDTP, mi.cb(AVDTP))

        # 1. device info (DID)
        await mi.w(UPNP, CMD_GET_INFO)
        typ, info = await mi.recv_parcel()
        remote_info = info[4:]
        log("info type", hex(typ), info.hex(), repr(remote_info))
        assert len(remote_info) == 20, f"unexpected DID length {len(remote_info)}"

        # 2. send our public key
        priv = ec.generate_private_key(ec.SECP256R1())
        pub = priv.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)[1:]
        await mi.w(UPNP, CMD_SET_KEY)
        print(">>> If the laser beeps or shows anything, press its button now (waiting 30 s)", flush=True)
        try:
            await mi.send_parcel(0x03, pub, t=30)
        except asyncio.TimeoutError:
            log("no answer to key exchange; testing old token login on a fresh request")
            for q in mi.q.values():
                while not q.empty(): q.get_nowait()
            try:
                ok = await mi.login()
                log("OLD TOKEN STILL WORKS -> laser is still paired" if ok else "old token rejected")
            except Exception as e:
                log("old token login failed:", type(e).__name__, e)
            return

        # 3. receive device public key
        typ, remote_key = await mi.recv_parcel()
        log("remote key type", hex(typ), len(remote_key), "bytes")
        rpub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), b"\x04" + remote_key)
        shared = priv.exchange(ec.ECDH(), rpub)
        d = HKDF(hashes.SHA256(), 64, None, b"mible-setup-info").derive(shared)
        token, bind_key, a = d[:12], d[12:28], d[28:44]

        # 4. send encrypted DID
        did_ct = AESCCM(a, tag_length=4).encrypt(bytes(range(16, 28)), remote_info, b"devID")
        await mi.send_parcel(0x00, did_ct)

        # 5. confirm
        await mi.w(UPNP, CMD_AUTH)
        r = await mi.get(UPNP, 10)
        if r != REGISTER_OK:
            log(f"REGISTER FAILED: {r.hex()}")
            return
        log("REGISTER OK")

    keys_path = HERE / "laser_keys.json"
    backup = HERE / f"laser_keys.backup-{int(time.time())}.json"
    shutil.copy(keys_path, backup)
    keys = json.loads(keys_path.read_text())
    keys.update(token=token.hex(), bind_key=bind_key.hex(),
                did=remote_info.strip(b"\0").decode(errors="replace"),
                paired_by="mipair.py (no Xiaomi Home)")
    keys.pop("ble_key", None)  # cloud beacon key no longer valid after re-pairing
    keys_path.write_text(json.dumps(keys, indent=2))
    print(f"New token saved to laser_keys.json (old keys in {backup.name})", flush=True)

if __name__ == "__main__":
    asyncio.run(main())
