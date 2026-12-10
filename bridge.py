"""WebSocket bridge: laser -> Room Mapper, for browsers without Web Bluetooth.

Put this file next to milogin.py / laser_reader.py / laser_keys.json
(the xiaomi-laser-measure repo), then:

    pip install websockets
    python bridge.py              # serves ws://localhost:8765
    python bridge.py --services   # list the laser's GATT services/characteristics

In Room Mapper, click "Python bridge". Reconnects to the laser automatically.
"""
import asyncio, json, sys
import websockets
from bleak import BleakClient, BleakScanner
from cryptography.hazmat.primitives.ciphers.aead import AESCCM
import milogin
from milogin import Mi, MAC, UPNP, AVDTP
from laser_reader import decode, DATA

PORT = 8765
clients = set()
last_status = {"type": "status", "text": "Bridge running", "state": "busy"}


def send(msg):
    global last_status
    if msg["type"] == "status":
        last_status = msg
        print(msg["text"], flush=True)
    websockets.broadcast(clients, json.dumps(msg))


def status(text, state="busy"):
    send({"type": "status", "text": text, "state": state})


async def handler(ws):
    clients.add(ws)
    await ws.send(json.dumps(last_status))
    try:
        await ws.wait_closed()
    finally:
        clients.discard(ws)


async def laser_loop():
    milogin.log = lambda *a: None
    while True:
        try:
            status("Searching for the laser (phone Bluetooth off)...")
            dev = None
            while dev is None:
                dev = await BleakScanner.find_device_by_address(MAC, timeout=10)
            gone = asyncio.Event()
            async with BleakClient(dev, timeout=20, disconnected_callback=lambda _: gone.set()) as c:
                mi = Mi(c)
                session = {}

                def on_data(_, d):
                    d = bytes(d)
                    if not session:
                        return
                    ctr = int.from_bytes(d[:2], "little")
                    nonce = mi.dev_iv + bytes(4) + ctr.to_bytes(4, "little")
                    try:
                        pt = AESCCM(mi.dev_key, tag_length=4).decrypt(nonce, d[2:], None)
                    except Exception:
                        return
                    mm = decode(pt)
                    if mm is not None:
                        print(f"measurement {mm} mm", flush=True)
                        send({"type": "measurement", "mm": mm})

                await c.start_notify(UPNP, mi.cb(UPNP))
                await c.start_notify(AVDTP, mi.cb(AVDTP))
                await c.start_notify(DATA, on_data)
                if not await mi.login():
                    status("Laser login failed (check the token)", "err")
                    await asyncio.sleep(5)
                    continue
                session["ok"] = True
                status("Laser connected via bridge", "on")
                await gone.wait()
                status("Laser disconnected, retrying...", "err")
        except Exception as e:
            status(f"Laser error: {e}", "err")
            await asyncio.sleep(3)


async def list_services():
    async with BleakClient(MAC, timeout=20) as c:
        for s in c.services:
            print(f"service {s.uuid}")
            for ch in s.characteristics:
                print(f"   char {ch.uuid}  {','.join(ch.properties)}")


async def main():
    async with websockets.serve(handler, "localhost", PORT):
        print(f"Room Mapper bridge on ws://localhost:{PORT}", flush=True)
        await laser_loop()


if __name__ == "__main__":
    try:
        asyncio.run(list_services() if "--services" in sys.argv else main())
    except KeyboardInterrupt:
        pass
