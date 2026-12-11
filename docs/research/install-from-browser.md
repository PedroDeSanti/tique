# Installing a face from the browser

Research only. Nothing here was run against a watch or a phone.

**Verdict:** possible in principle, on **Chrome for Android 138 or later**, with the band already bonded to that phone and Samsung's plugin (or Fit3 App) disconnected. Android is the one platform that covers both halves in Chrome: Web Bluetooth (GATT) for the commands and Web Serial over RFCOMM for the file. Desktop Chrome also has both APIs, but the band would have to be paired with the computer instead of the phone. That is unproven and probably means taking the band away from the phone. Two things are unproven and decide the matter. Can Web Bluetooth complete the band's 105-byte handshake? Does Chrome's serial chooser list the band's custom RFCOMM service? Stages 0 and 1 below test both without writing anything to the band.

Markers: **[code]** = Fit3 App source (paths are relative to `prior-art/Fit3-App/app/src/main/java/io/github/yuriyurin/fit3companion/`; the toolkit is `prior-art-ext/fit3-toolkit/`), **[docs]** = official or project docs, **[hypothesis]** = not verified.

## 1. Protocol

### 1.1 Two channels

| Channel | What | Where |
|---|---|---|
| BLE GATT | Service `00001a1a-0000-1000-8000-00805f9b34fb`. Notify char `797ae4e9-2e58-4fe8-b48d-b5c79599fb9b` (replies), write char `63e30bad-4206-4596-839f-e47cbf7a4b5d` (requests), CCCD `0x2902` | [code] `ble/Fit3BleClient.kt:118-121` |
| BT Classic RFCOMM | Service class UUID `db764ac8-4b08-7f25-aafe-59d03c27bae3` (SPP-style, channel 29). Plain ASCII commands with no terminator, then raw blocks | [code] `ble/Fit3BleClient.kt:1475-1476`; [docs] toolkit `docs/protocol.md:3-7` |

The commands go over GATT and the file goes over RFCOMM. On stock firmware the RFCOMM service accepts a connection only on the setup screen after a reset ([docs] toolkit `docs/protocol.md:3-4`). Fit3 App sends GATT **BT_OPEN** before every RFCOMM connect, so BT_OPEN is what opens it [hypothesis, from the order in `Fit3BleClient.kt:1461-1483` and `ble/BandFileManager.kt:107`].

### 1.2 GATT link setup

1. LE connect (`Fit3BleClient.kt:375`) → request MTU 517 (`:389`). The app fails if the MTU is below 108 (`:418`), because the handshake below is 105 bytes in one write. [code]
2. Discover the service, get both characteristics, enable notifications through the CCCD (`:428-457`). Then wait up to **15 s** for the band to speak (`:466-470`). [code]
3. **Handshake, started by the band:** the band notifies a 105-byte packet with `byte[0]=0x68 (104)` and `byte[1]=0x14` (CAPABILITY_REQUEST). The phone writes back the same 105 bytes with `byte[1]=0x15`. Bytes `0x2c..0x2d` (big-endian) are the **transport MTU** for all later frames, 15–500. [code] `protocol/Fit3SapCodec.kt:199-213`, `Fit3BleClient.kt:510-515`
4. Fit3 App then runs a 4-step OOBE (WatchInfo → DeviceStatus → InitSettings with time and locale → UserAgreement; "the watch may restart"). It also polls the current face 4 s after the handshake if setup is idle. [code] `Fit3BleClient.kt:523-534, 2121-2181`. **A PoC should skip OOBE.** Whether the face service answers without OOBE is a [hypothesis] that Stage 1 tests.
5. Writes go one at a time. The app uses write-with-response when the characteristic has the WRITE property, with an 8 s timeout per write. Otherwise it uses write-without-response with 250 ms pacing. Every frame must fit in `ATT_MTU − 3`. [code] `Fit3BleClient.kt:441, 2183-2230`

### 1.3 SAP framing (both directions on GATT)

- **Message** (Samsung SAMessage, "fixed" format): first byte `format<<7 | type<<6 | id` (type 0 = request, 1 = response). Then parameters as `paramId, value`. Strings are `paramId, len, bytes`; ints are `paramId` plus 4 bytes little-endian. [code] `protocol/SaMessageCodec.kt:16-58`
- **Single frame:** `L L | 00 40 svc svc | message | crcHi crcLo`, where `L` = body length (≤255, written twice). Above a transport MTU of 256 the prefix is `lenHi lenLo crcHi crcLo` instead. The CRC is CRC-16/ARC (poly 0xA001 reflected, init 0) over the body, big-endian. [code] `Fit3SapCodec.kt:183-197, 215-222, 272-283`
- **Fragmented message** (when it doesn't fit the transport MTU): flag byte `kind<<1`, where kind 1 = first, 2 = continue, 3 = last, and 0 = single. Sequence byte `stream<<5 | seq` (seq 0..15). The first fragment carries `svc svc`. The receiver keeps one message at a time, at most 4096 bytes, and drops it on any mismatch. [code] `Fit3SapCodec.kt:229-270, 293-323, 373-413`
- Test vectors (computed from the description above):
  - GET_CURRENT on service 6: `05 05 00 40 06 06 02 a0 77`
  - GET_ALL_INFO: `05 05 00 40 06 06 00 61 f6`
  - BATTERY on service 11: `05 05 00 40 0b 0b 02 f3 e2`

Services used: **6** watchface, **11** settings/battery, **30** OTA/file transfer. [code] `Fit3SapCodec.kt:12, 17, 22`

### 1.4 (a) List installed faces (read-only)

| Step | Send (service 6) | Reply | Source |
|---|---|---|---|
| Current face | `02` | `42 04 <idLow> 1d <sampler>` (exactly 5 bytes) | [code] `Fit3SapCodec.kt:26, 328-349`; `Fit3BleClient.kt:1289-1292` |
| All info + list | `00` (8 s timeout) | `40 00 <currentIdLow> 01 <max> 02 <n> 03 <n>` + n entries | [code] `Fit3SapCodec.kt:28, 59-71`; `Fit3BleClient.kt:1310-1327` |
| (older list form) | `01` | `41 03 <n>` + entries | [code] `Fit3SapCodec.kt:27, 104-110` |

- **Entry:** `0x18, fieldCount, then fields`. Fields 5 (version), 6 (name), 7 (description) and 19 (background) are `len + bytes`. Field 17 is `len + raw bytes`. Fields 4, 8–16, 18, 29 and 30 are one byte each: 4 = id low byte, 8/29 = sampler (style), 11 = current flag. Unknown fields abort the parse. [code] `Fit3SapCodec.kt:112-171`
- **Ids:** field 4 holds only the low byte. The full id (1..99999) is recovered from the name `wf_name-NNNNN`, whose low byte must equal field 4. `max` is the band's face-list limit. [code] `Fit3SapCodec.kt:161-166, 64-66`
- Battery (needed for the install guard): service 11, send `02`, reply `42 … 05 <percent> 06 <charging>`. [code] `protocol/Fit3BatteryCodec.kt:5, 14-39`

### 1.5 (b) Install a custom face

**Preconditions** [code] `Fit3BleClient.kt:1386-1432`:
- The BIN passes validation: at most 4 MiB, file name `SM-R390_NNNNN_256x402.bin` (`ble/FaceBinValidator.kt:14, 79`; `ble/FaceOtaTransport.kt:15-16`).
- Face id is 1..99999 and sampler is 0..9. Ids above 255 need sampler 0 and the "extended" path.
- No other operation is pending, and the list from §1.4 is fresh, with `max` known.
- There is room: the same id+sampler is already installed, or the count is below `max` (`protocol/Fit3FacePolicy.kt:17-19`).
- Battery is **≥ 30 %** when known (`:1416`).
- The band is **bonded** with the OS (the RFCOMM socket is taken from the bonded devices list, `:1425-1432`).
- Tique uses face ids **201–250** (`packages/project/src/schema.ts:224`), so it always takes the ≤255 path.

**Sequence:**

| # | Channel | Send | Expect | Timeout | Source |
|---|---|---|---|---|---|
| 1 | GATT svc 30 | FILE_INFO `01 03 06 04 <nameLen> <name> 05 <size LE32>` (param 3 = file type 6 = face) | Reply `41 01 <1=accept>` (shape from the media path). Fit3 App does **not** wait; it just pauses 150 ms. | – | [code] `Fit3BleClient.kt:1448-1461`; `protocol/Fit3MediaFileCodec.kt:16-21` |
| 2 | GATT svc 30 | BT_OPEN `02` | `42 01 <1=ok / 0=refused>` (a 4-byte param 6 may follow). Fit3 App's file manager waits up to 30 s, then 750 ms more. The face path doesn't wait. | 30 s | [code] `Fit3BleClient.kt:1463-1465`; `protocol/Fit3FileSession.kt:6-23`; `ble/BandFileManager.kt:107` |
| 3 | RFCOMM | connect to UUID `db76…bae3` | – | 20 s (file manager) | [code] `Fit3BleClient.kt:1475-1483`; `BandFileManager.kt:82-88` |
| 4 | RFCOMM | `30` (ASCII) | `300` | 8 s | [code] `ble/FaceOtaTransport.kt:23-24` (toolkit sends `300`: [docs] `docs/protocol.md:15`) |
| 5 | RFCOMM | `33bin,/user/wf/<name>,<size>` | `330` (failure: `open error:-2, 331`) | 8 s | [code] `FaceOtaTransport.kt:17, 25-26`; [docs] `protocol.md:16` |
| 6 | RFCOMM | Per 39,600-byte window: writes of 960 bytes; the last write of the window carries the tail plus the CRC32 (LE) of the window | `310` ok / `311` resend (3 retries max) | 12 s/window | [code] `FaceOtaTransport.kt:10-12, 27-43, 51-69` |
| 7 | RFCOMM | `32` | `320` | 15 s | [code] `FaceOtaTransport.kt:44-45` |
| 8 | RFCOMM | (250 ms pause) `34` | `340` | 8 s | [code] `FaceOtaTransport.kt:46-48` |
| 9 | GATT svc 30 | BT_CLOSE `03`. This always runs, also on failure. Close the socket 500 ms later. | – | – | [code] `Fit3BleClient.kt:1501-1509, 1569-1578` |
| 10 | GATT svc 6 | (1 s later, id ≤ 255) INSTALL `04 04 <id> 1d <sampler>` | `44 16 <status> 04 <id> 1d <sampler>` | – | [code] `Fit3BleClient.kt:1510-1526`; `Fit3SapCodec.kt:80-94` |
| 11 | GATT svc 6 | (500 ms after status 1) GET_ALL_INFO `00` | The id+sampler is in the list = installed | 8 s | [code] `Fit3BleClient.kt:627-636, 587-597` |

- **INSTALL status values:** 1 ok, 2 low battery, 3 file not found, 4 format rejected, 5/6 memory or list full, anything else a generic refusal. [code] `Fit3BleClient.kt:631-643`
- **Overall deadlines:** 180 s in total, 30 s without progress, and 15 s after the transfer while waiting for confirmation. [code] `protocol/FaceInstallDeadline.kt:4-10`
- **Errors** show up in two ways: an unexpected ASCII token (for example `331`, or `AT^FI…`) or a timeout on RFCOMM, and a status byte on GATT. A GATT disconnect cancels the install (`Fit3BleClient.kt:402`).
- **Extended install (id > 255):** no INSTALL is sent, because INSTALL carries only one id byte and would hit the low-byte alias. The band installs the file by itself when it receives it. Its acknowledgement carries an id worked out by a buggy parse of the file name (for 99999 it acknowledges 2), so the acknowledgement is only provisional. Success requires a fresh list that shows the full `wf_name-NNNNN`. Sampler must be 0. [code] `protocol/ExtendedFaceInstall.kt:3-31`; `Fit3BleClient.kt:1397-1398, 1515-1520, 1537-1553`. This does not apply to Tique (201–250).
- **Never send:** `00AT^OTA_UPDATE`, and nothing from the `FI^` family (`FORMAT`, `RM` and `RMDIR` exist). [docs] toolkit `docs/protocol.md:41-44`

## 2. Browser API mapping

### Web Bluetooth (GATT)

- `navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'Galaxy Fit3' }], optionalServices: ['00001a1a-0000-1000-8000-00805f9b34fb'] })`. A service you don't filter on must be listed in `optionalServices`, or accessing it throws. The call needs a user gesture and HTTPS. [docs] [developer.chrome.com/docs/capabilities/bluetooth](https://developer.chrome.com/docs/capabilities/bluetooth)
  - Fit3 App matches names containing "Fit3" or "R390" ([code] `Fit3BleClient.kt:306-308`). The advertised name is "Galaxy Fit3 (xxxx)" ([docs] toolkit `src/device/f3_link.py:8`).
- **Blocklist:** none of the four UUIDs is blocklisted. The CCCD `0x2902` is "exclude-writes": the page can't write it directly, but `startNotifications()` writes it for you. [docs] [gatt_blocklist.txt](https://github.com/WebBluetoothCG/registries/blob/master/gatt_blocklist.txt)
- **Notify and write:** `startNotifications()` plus `characteristicvaluechanged`. Use `writeValueWithResponse` when `properties.write` is set, otherwise `writeValueWithoutResponse` with 250 ms pacing. Queue every operation, because parallel GATT operations fail on some platforms [docs, same Chrome page].
- **MTU (main risk):** a page cannot request or read the MTU. On Android only, Chrome now asks for a larger ATT MTU ([docs] [W3C thread, F. Beaufort 2024](https://lists.w3.org/Archives/Public/public-web-bluetooth-log/2024Apr/0028.html); [web-bluetooth#383](https://github.com/WebBluetoothCG/web-bluetooth/issues/383)). The 105-byte handshake needs MTU ≥ 108, or a long write that the band may not support [hypothesis]. Desktop platforms may stay at 23.
- **Pairing:** pairing on demand when an encrypted characteristic is accessed is listed for Android and macOS only. On Linux Web Bluetooth is "partially implemented and not supported" and needs `#enable-experimental-web-platform-features`. [docs] [implementation-status.md](https://github.com/WebBluetoothCG/web-bluetooth/blob/main/implementation-status.md). Fit3 App relies on Android's own prompt ("confirm pairing on the band screen", [code] `MainActivity.kt:2599`).

### Web Serial over Bluetooth RFCOMM

- `navigator.serial.requestPort({ allowedBluetoothServiceClassIds: [UUID], filters: [{ bluetoothServiceClassId: UUID }] })`, then `port.open({ baudRate: 115200 })`. `baudRate` is required; for RFCOMM it is presumably ignored [hypothesis]. A custom (non-SIG-base) UUID such as `db764ac8-…` must be listed in `allowedBluetoothServiceClassIds`. Only **paired** Bluetooth Classic devices appear. Desktop support starts at Chrome 117. [docs] [Serial over Bluetooth on the web](https://developer.chrome.com/blog/serial-over-bluetooth)
- **Chrome for Android: yes, since Chrome 138.** The release notes say: "Chrome on Android now supports Web Serial API over Bluetooth RFCOMM." [docs] [Chrome 138 release notes](https://developer.chrome.com/release-notes/138), [chromestatus 5139978918821888](https://chromestatus.com/feature/5139978918821888)
  - Limits from the [Intent to Ship](https://groups.google.com/a/chromium.org/g/blink-dev/c/BqUGCcurReE): the `connect`/`disconnect` events and `SerialPort.connected` are not fully supported on Android, and there is no WebView. That rules out a WebView wrapper and Tique inside an in-app browser.
- **Chooser listing (unknown):** whether the Android chooser lists the band depends on the service UUIDs Android has cached from the band's SDP record. Fit3 App's `createRfcommSocketToServiceRecord` does an SDP lookup by that UUID, which suggests the record exists [hypothesis].

### Step → API

| Step | API |
|---|---|
| Connect, handshake, list, battery, FILE_INFO, BT_OPEN, BT_CLOSE, INSTALL, verify | Web Bluetooth |
| `30` … `34` file transfer | Web Serial (`port.writable` / `port.readable`) |
| CRC-16/ARC, CRC32 | Plain JS, about 10 lines each |

## 3. Blockers

1. **Only one controller at a time.** Fit3 App says not to run it and the official plugin on the same band at the same time ([docs] Fit3-App `README.md:52`). On Android, Chrome's GATT client would share the LE link with the plugin and receive the same notifications. The capability handshake is probably not repeated for a second subscriber [hypothesis]. The user must force-stop the Galaxy Wearable / Fit3 plugin and revoke its Nearby devices permission, or close Fit3 App's foreground service. fitface-studio's rule ("Discovery needs the plugin connected; transfer needs it released", `prior-art/fitface-studio/README.md:113`) is about Samsung's Accessory SDK path. Our raw-GATT path needs the plugin released for the **whole** session [hypothesis].
2. **OS bonding.** Web Serial lists only paired devices. On Android the band is already bonded to the phone, so that case is fine. Desktop would need a PC bond, and the band most likely keeps a single phone [hypothesis]. The toolkit's no-pairing RFCOMM works only with a **patched firmware** ([docs] toolkit `docs/firmware.md:76-85`).
3. **Discoverability.** The Web Bluetooth chooser shows devices that are advertising. A band that is bonded but connected elsewhere, or idle, may not appear until the plugin lets go [hypothesis].
4. **User gestures.** `requestDevice` and `requestPort` each need a click. A chooser left open usually outlasts the transient activation, so plan two buttons ("Connect band", "Allow file channel") [hypothesis]. After the first grant, `navigator.serial.getPorts()` returns the port without a prompt; `bluetooth.getDevices()` is still behind a flag on some platforms.
5. **MTU and long writes** on desktop (§2).
6. **Platform:** Linux Web Bluetooth needs a flag. iOS and Firefox have neither API. Tique's HTTPS hosting is fine. If Tique is ever embedded in an iframe, the frame needs `allow="bluetooth; serial"` (Permissions Policy).

## 4. Proof of concept in stages

Every stage runs on Chrome for Android ≥ 138 over HTTPS, with the plugin stopped. Use a page separate from Tique.

| Stage | Does | Proves | What could go wrong on the band |
|---|---|---|---|
| 0 | `requestDevice` + `connect` + discover the service; `requestPort` + `getInfo()` **without `open()`** | The chooser finds the band; the UUIDs are reachable; the RFCOMM service is listed | Nothing is written. Android may show a pairing prompt. |
| 1 | `startNotifications`, answer the 105-byte handshake, send `GET_CURRENT`, `GET_ALL_INFO`, `BATTERY`; log everything | Handshake and framing are correct; the face service answers without OOBE; the face list | Handshake writes are harmless [hypothesis]. Not sending OOBE avoids the possible restart. |
| 2 | FILE_INFO + BT_OPEN, wait for `42 01 01`, `port.open()`, send `34` → `340`, close the port, BT_CLOSE | The RFCOMM gate opens through GATT, and Web Serial reaches it | Leaving the channel open once left Galaxy Wearable stuck on "Updating info"; a band restart fixed it ([docs] toolkit `protocol.md:50`). Always send BT_CLOSE. |
| 3 | Full transfer of a validated Tique BIN with an **unused** id (201–250 not in the list) and room in the list, battery ≥ 30 % | File write and windowed CRC; `/user/wf/` receives the file | An interrupted write leaves a partial file in `/user/wf`. INSTALL is not sent yet. |
| 4 | INSTALL + verify through GET_ALL_INFO | End-to-end install | Status 4 (format) or 5/6 (full). A bad BIN could crash the face renderer; recover by selecting another face. |

Sketch (stages 0–1). Untested, not for use on a device as is:

```js
const SVC = '00001a1a-0000-1000-8000-00805f9b34fb';
const NOTIFY = '797ae4e9-2e58-4fe8-b48d-b5c79599fb9b';
const WRITE = '63e30bad-4206-4596-839f-e47cbf7a4b5d';
const FILE_SVC = 'db764ac8-4b08-7f25-aafe-59d03c27bae3';

const crc16 = (bytes) => bytes.reduce((crc, b) => {
  crc ^= b;
  for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  return crc;
}, 0);

const frame = (service, message) => {
  const body = [0x00, 0x40, service, service, ...message];
  const crc = crc16(body);
  return new Uint8Array([body.length, body.length, ...body, crc >> 8, crc & 0xff]);
};

async function connectBand() {
  const device = await navigator.bluetooth.requestDevice({
    filters: [{ namePrefix: 'Galaxy Fit3' }], optionalServices: [SVC] });
  const service = await (await device.gatt.connect()).getPrimaryService(SVC);
  const notify = await service.getCharacteristic(NOTIFY);
  const write = await service.getCharacteristic(WRITE);
  const send = (bytes) => write.properties.write
    ? write.writeValueWithResponse(bytes) : write.writeValueWithoutResponse(bytes);
  notify.addEventListener('characteristicvaluechanged', async ({ target }) => {
    const bytes = new Uint8Array(target.value.buffer);
    if (bytes.length === 105 && bytes[1] === 0x14) {
      const reply = bytes.slice(); reply[1] = 0x15;
      await send(reply);
      await send(frame(6, [0x02]));   // current face
      await send(frame(6, [0x00]));   // all faces info
      return;
    }
    console.log('rx', [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(' '));
  });
  await notify.startNotifications();
}

const pickFilePort = () => navigator.serial.requestPort({
  allowedBluetoothServiceClassIds: [FILE_SVC], filters: [{ bluetoothServiceClassId: FILE_SVC }] });
```

Stages 2 and later add: a fragment reassembler (§1.3), a serial reader that matches the ASCII tokens, the window/CRC32 writer, and a `finally` that always sends BT_CLOSE.

## Sources

- [Chrome: Communicating with Bluetooth devices over JavaScript](https://developer.chrome.com/docs/capabilities/bluetooth)
- [Chrome: Serial over Bluetooth on the web](https://developer.chrome.com/blog/serial-over-bluetooth)
- [Chrome 138 release notes](https://developer.chrome.com/release-notes/138) · [ChromeStatus 5139978918821888](https://chromestatus.com/feature/5139978918821888) · [Intent to Ship: Web Serial over Bluetooth on Android](https://groups.google.com/a/chromium.org/g/blink-dev/c/BqUGCcurReE) · [Intent to Ship: Web Serial for RFCOMM (desktop)](https://groups.google.com/a/chromium.org/g/blink-dev/c/P4YwDCcvdvs)
- [Web Bluetooth GATT blocklist](https://github.com/WebBluetoothCG/registries/blob/master/gatt_blocklist.txt) · [Web Bluetooth implementation status](https://github.com/WebBluetoothCG/web-bluetooth/blob/main/implementation-status.md) · [web-bluetooth#383 (MTU)](https://github.com/WebBluetoothCG/web-bluetooth/issues/383)
