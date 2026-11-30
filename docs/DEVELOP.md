# UNS-as-Code Explorer

> **Beta 0.1.4 — not a final version.**

A read-only desktop explorer for a Unified Namespace — NATS, MQTT or Kafka — as simple as MQTT Explorer.
Without a model it shows the topic tree, live values, telemetry vs transactional (with the reason), data quality and naming findings.
With a UNS-as-Code model git it adds the semantics: the plant from the model's instances, profiles, units, ISA-95 objects, the rules
on an attribute and where their band comes from, "follow a work order", "follow a decision" and the gaps between model and broker.

The Explorer only reads: it never publishes to a broker, never commits Kafka offsets and never writes to the model git.
No telemetry, no phone-home.

## Download

**Published 0.2.0 (public repo, always the newest):**
- Windows setup, per user, no admin rights: [https://github.com/TobiasLante/uns-as-code-explorer/releases/latest/download/UNS-as-Code-Explorer-win-x64-setup.exe](https://github.com/TobiasLante/uns-as-code-explorer/releases/latest/download/UNS-as-Code-Explorer-win-x64-setup.exe)
- Windows portable zip: [https://github.com/TobiasLante/uns-as-code-explorer/releases/latest/download/UNS-as-Code-Explorer-win-x64.zip](https://github.com/TobiasLante/uns-as-code-explorer/releases/latest/download/UNS-as-Code-Explorer-win-x64.zip)
- Linux AppImage: [https://github.com/TobiasLante/uns-as-code-explorer/releases/latest/download/UNS-as-Code-Explorer-linux-x86_64.AppImage](https://github.com/TobiasLante/uns-as-code-explorer/releases/latest/download/UNS-as-Code-Explorer-linux-x86_64.AppImage)
- Linux tar.gz (no FUSE, no root): [https://github.com/TobiasLante/uns-as-code-explorer/releases/latest/download/UNS-as-Code-Explorer-linux-x64.tar.gz](https://github.com/TobiasLante/uns-as-code-explorer/releases/latest/download/UNS-as-Code-Explorer-linux-x64.tar.gz)

Not signed: Windows SmartScreen asks once ("More info" → "Run anyway").

## Run it

- **Windows:** unzip `UNS-as-Code-Explorer-win-x64.zip`, start `UNS-as-Code Explorer.exe` (not signed yet). Windows treats an unsigned
  download with care, three times:
  1. **The browser:** Edge may say the file "is not commonly downloaded". Open the downloads (… next to the file) → **Keep** (German:
     **Behalten**) → **Keep anyway** (**Trotzdem behalten**).
  2. **The zip, before unpacking:** right-click the zip → **Properties** (**Eigenschaften**) → at the bottom, under **Security**
     (**Sicherheit**: "Die Datei stammt von einem anderen Computer …") tick **Unblock** (**Zulassen**) → **OK**. Unpacked without
     this, every file keeps the internet mark and Windows asks again for each one.
  3. **The first start:** SmartScreen says "Windows protected your PC" (**Der Computer wurde durch Windows geschützt**) → **More info**
     (**Weitere Informationen**) → **Run anyway** (**Trotzdem ausführen**). Once.
- **Linux:** `UNS-as-Code-Explorer-linux-x86_64.AppImage` (needs FUSE 2), or the unpacked folder: `./uns-as-code-explorer`
  (an unpacked folder without a root-owned SUID `chrome-sandbox` needs `--no-sandbox`). `./install-desktop-entry.sh` in that
  folder adds it to the desktop's app list (launcher, dock) with its icon.
- **Connect:** NATS (`nats://` or `tls://`, user + password, a `.creds` file, a CA file), MQTT (`mqtt://`, `mqtts://`), Kafka
  (`kafka://host:9092[,host2:9092]`, `kafka+ssl://`). With a CA file TLS is required — never a silent fall back to plain text.
- **Model (optional):** a local clone of your UNS-as-Code model git; pick a release tag `unsac/<x.y.z>` and the site.

## Develop

```sh
npm install
npm test            # every package (node --test via tsx); connector tests start NATS / Mosquitto / Kafka in Docker
npm run typecheck
cd apps/desktop && npm run pack && npm run pack:win    # Linux dir + AppImage, Windows zip
npm run smoke                                           # the page in headless Chromium, wired to the real handlers
```

The public download page (README, changelog, security) is in [public/](public/).

Docs: [flows](docs/FLOWS-0.1.md) · [architecture](docs/ARCHITECTURE.md) · [plan](docs/PLAN-0.1.md) · the coding harness and its
lessons: [briefs/local](briefs/local/README.md).

## Licence

Apache-2.0 — see [LICENSE](LICENSE).
