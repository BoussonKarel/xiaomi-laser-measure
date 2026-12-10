"""Live reader for the Mi Smart Laser Measure (hoto.etool.mf01) without Xiaomi Home.

Connects, logs in with the token from laser_keys.json, and prints each
measurement. Phone Bluetooth must be off (the laser allows one connection).

Usage: python laser_reader.py [seconds]   (default: run until Ctrl+C)
"""
import asyncio, sys
from bleak import BleakClient, BleakScanner
from cryptography.hazmat.primitives.ciphers.aead import AESCCM
import milogin
from milogin import Mi, MAC, log

DATA = "0000fea8-0000-1000-8000-00805f9b34fb"


def decode(pt: bytes):
    # Layout: [seq] 03 00 04 04 [value, big-endian, mm]
    # Verified: ..0844 -> 2116, ..05b4 -> 1460, ..0444 -> 1092, ..04fc -> 1276, ..01bb -> 443.
    # Other message types (e.g. "03 11 0a ...") are status data sent after login.
    if len(pt) >= 6 and pt[1:5] == bytes.fromhex("03000404"):
        return int.from_bytes(pt[5:], "big")
    return None


async def main():
    secs = float(sys.argv[1]) if len(sys.argv) > 1 else None
    print("Waiting for the laser (turn on its Bluetooth; phone Bluetooth off)...", flush=True)
    dev = None
    while dev is None:
        dev = await BleakScanner.find_device_by_address(MAC, timeout=10)
    async with BleakClient(dev, timeout=20) as c:
        log("connected")
        mi = Mi(c)
        state = {"logged_in": False}

        def on_data(_, d):
            d = bytes(d)
            if not state["logged_in"]:
                return
            ctr = int.from_bytes(d[:2], "little")
            nonce = mi.dev_iv + bytes(4) + ctr.to_bytes(4, "little")
            try:
                pt = AESCCM(mi.dev_key, tag_length=4).decrypt(nonce, d[2:], None)
            except Exception:
                log(f"undecryptable {d.hex()}")
                return
            mm = decode(pt)
            if mm is not None:
                log(f"MEASUREMENT  {mm} mm  =  {mm/1000:.3f} m    (raw {pt.hex()})")
            else:
                log(f"other        raw {pt.hex()}")

        milogin.log = lambda *a: None  # quiet the handshake chatter
        await c.start_notify(milogin.UPNP, mi.cb(milogin.UPNP))
        await c.start_notify(milogin.AVDTP, mi.cb(milogin.AVDTP))
        await c.start_notify(DATA, on_data)
        if not await mi.login():
            print("login failed"); return
        state["logged_in"] = True
        print("Logged in. Take measurements on the laser...", flush=True)
        if secs:
            await asyncio.sleep(secs)
        else:
            await asyncio.Event().wait()

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
