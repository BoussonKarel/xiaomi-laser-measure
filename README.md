# Mi Smart Laser Measure over BLE, without Xiaomi Home

Python scripts that read measurements from the Xiaomi **Mi Smart Laser Measure**
(HOTO, model `hoto.etool.mf01`) directly over Bluetooth LE, without the Xiaomi Home app.

Tested on Windows 11 with Python 3.13 and [bleak](https://github.com/hbldh/bleak).

## Files

| File | What it does |
|---|---|
| `laser_reader.py` | Connects, logs in, and prints every measurement live |
| `mipair.py` | Pairs a reset laser and creates your own token (no Xiaomi account needed) |
| `milogin.py` | MiBLE login handshake and parcel protocol, used by the other two |
| `bridge.py` | WebSocket bridge that sends measurements to the Room Mapper app |
| `laser_keys.example.json` | Template for `laser_keys.json` (your MAC address and token) |

## Room Mapper app

[`docs/`](docs/) holds **Room Mapper**, a web app (installable on Android) that pairs with the laser,
logs in over Web Bluetooth and maps rooms wall by wall. It exports OBJ (3D), DXF (CAD), SVG and JSON.
Open it at **https://boussonkarel.github.io/xiaomi-laser-measure/** in Chrome or Edge, or on Android.
See [docs/README.md](docs/README.md). `bridge.py` forwards measurements to the app over a WebSocket,
for browsers without Web Bluetooth.

## Setup

```
pip install -r requirements.txt
copy laser_keys.example.json laser_keys.json
```

Put your laser's Bluetooth MAC address in `laser_keys.json`, then get a token in one of two ways:

- **Pair it yourself (no Xiaomi account):** reset the laser, turn its Bluetooth on, run
  `python mipair.py`. It writes the new token into `laser_keys.json`.
  The laser will no longer work with Xiaomi Home until it is re-added there.
- **Use the token from Xiaomi Home:** if the laser is already paired in Xiaomi Home, get its
  token with [Xiaomi Cloud Tokens Extractor](https://github.com/PiotrMachowski/Xiaomi-cloud-tokens-extractor)
  and put it in `laser_keys.json`.

## Usage

```
python laser_reader.py
```

```
Logged in. Take measurements on the laser...
 19.71s MEASUREMENT  2116 mm  =  2.116 m    (raw 0303000404000844)
```

The laser accepts **one** Bluetooth connection at a time: turn off your phone's Bluetooth
(or close anything else connected) or the PC won't find it.

## Protocol notes

- Service `FE95` (Xiaomi). Control on `0x0010`, parcel transfer on `0x0019`.
- **Pairing (register):** ECDH on P-256, HKDF-SHA256 (info `mible-setup-info`):
  bytes 0-11 are the token. The device ID is sent back AES-CCM encrypted (AAD `devID`).
- **Login:** random keys are exchanged, then HKDF-SHA256 over the token (info `mible-login-info`)
  gives the session keys (`dev_key`, `app_key`, `dev_iv`, `app_iv`).
- **Data:** indications on `0xFEA8`, laid out as `[counter LE16][AES-CCM ciphertext][4-byte tag]`,
  nonce `dev_iv + 0000 + counter LE32`.
- **Measurement:** the plaintext is `[seq] 03 00 04 04 [distance in mm, big-endian]`.

The handshake follows [dnandha/miauth](https://github.com/dnandha/miauth), which documents
the same MiBLE protocol for Xiaomi scooters.
