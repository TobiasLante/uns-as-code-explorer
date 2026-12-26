<p align="center"><img src="icon.png" width="96" alt=""></p>

# UNS-as-Code Explorer

**See what your factory's data means — and let Claude answer questions about your plant with the right context.**

The Explorer is a free desktop app for Windows that connects to the data hub of a factory — a *Unified Namespace* on NATS,
MQTT or Kafka — and shows every value live, together with what it means: which machine it belongs to, which order, which limit
applies. It only reads; it never changes anything in the plant.

**Compare** — the same question to Claude twice: once with the data as Anthropic's Claude for Manufacturing reads it today, once
with the UNS-as-Code context layer. You see side by side what the context changes, and a fixed rule checks both answers.

### Try it now — no login, no account, until 31 December 2026

Download the zip, unpack, start. One click on **Activate**, and you look into a running factory: injection moulding and CNC
machines, ERP orders, quality inspections, live machine data — each value explained by the plant's model. With your own Claude account, ask Claude about it and compare
the answers with and without the plant context. Sessions last 2 hours; the next one starts with one click. No sign-up, no
password, no sales call. The e-mail field is optional.

**[⬇ Download for Windows (zip, demo)](https://github.com/TobiasLante/uns-as-code-explorer/releases/download/v0.3.12/UNS-as-Code-Explorer-win-x64.zip)** · [all files](#download) · [step by step](#step-by-step)

> **Version 0.3.12** (26 December 2026) — Windows 10/11. Free and open source (Apache-2.0). Feedback welcome in [Issues](../../issues).

> [!IMPORTANT]
> **Works in company networks — update to 0.3.1.** Up to 0.3.0 the Explorer did not get out of a company network that sends the
> internet through a proxy or inspects TLS (Zscaler, Palo Alto, Netskope …): **Activate** ended with *"The key service cannot
> be reached right now"* and the demo plant did not connect. Since 0.3.1 the Explorer goes out the way your browser does: through the
> proxy set in Windows (including a PAC script and its exceptions) and with the certificates in the Windows certificate store.
> Nothing to set up. Still blocked? See [In a company network](#in-a-company-network).

![Compare: the same question with and without the plant context](docs/images/07-compare-live.png)

---

## Contents

- [In one minute — for managers](#in-one-minute--for-managers)
- [Download](#download)
- [Step by step](#step-by-step)
  1. [Install](#1-install)
  2. [First start: the demo plant](#2-first-start-the-demo-plant)
  3. [See the live data](#3-see-the-live-data)
  4. [Understand the plant](#4-understand-the-plant)
  5. [Ask Claude: Compare](#5-ask-claude-compare)
  6. [Claude Desktop](#6-claude-desktop)
  7. [Your own broker](#7-your-own-broker)
- [What Compare shows, in detail](#what-compare-shows-in-detail)
- [Questions people ask](#questions-people-ask)
  - [In a company network](#in-a-company-network)
- [Words used here](#words-used-here)
- [Code signing policy](#code-signing-policy)
- [Privacy](#privacy)
- [Licence](#licence)

---

## In one minute — for managers

| | |
|---|---|
| **What it is** | A viewer for the live data of a factory, with the meaning of each value from a model of the plant. |
| **What it shows** | Machines, orders, lots, inspections, limits — and where the systems (ERP, MES, machines) name the same thing differently. |
| **Why Claude** | AI answers about a plant are only as good as the context they get. Compare shows the difference on the same data, live. |
| **Risk** | None to the plant: the Explorer reads only. It never writes to the broker, the machines or the model. |
| **Cost** | The Explorer is free (Apache-2.0). Compare uses *your* Claude account (Claude Code or Claude Desktop). |
| **Try it** | Download, start, one click — the Explorer connects to our simulated plant. No account, no form. |

---

## Download

| System | File |
|---|---|
| Windows 10/11, demo | [UNS-as-Code-Explorer-win-x64.zip](https://github.com/TobiasLante/uns-as-code-explorer/releases/download/v0.3.12/UNS-as-Code-Explorer-win-x64.zip) — with the 2-hour demo access to our simulated plant (e-mail optional); no installation, no admin rights |
| Windows 10/11, setup | [UNS-as-Code-Explorer-win-x64-setup.exe](https://github.com/TobiasLante/uns-as-code-explorer/releases/download/v0.3.12/UNS-as-Code-Explorer-win-x64-setup.exe) — installs for your user (start menu, desktop); the same demo activation as the zip, and your own broker |
| Linux | follows with the next version |

Windows only. Checksums (`.sha256` next to each file) and older versions:
[Releases](../../releases).

---

## Step by step

### 1. Install

**Windows:** unpack the *Zip* and start `UNS-as-Code Explorer.exe` — nothing is installed. Or run the *setup*: it installs for your user (start menu, desktop), with the same demo activation. Neither needs administrator rights.
The program is not signed yet, so Windows asks up to three times:

1. **In the browser:** Edge may say the file "is not commonly downloaded". Open the downloads (**…** next to the file) → **Keep**
   (German: **Behalten**) → **Keep anyway** (**Trotzdem behalten**).
2. **The zip only, before unpacking:** right-click the zip → **Properties** (**Eigenschaften**) → at the bottom, under **Security**
   (**Sicherheit**: "This file came from another computer …") tick **Unblock** (**Zulassen**) → **OK**. Unpacked without this, every
   file keeps the internet mark and Windows asks again.
3. **At the first start:** "Windows protected your PC" (**Der Computer wurde durch Windows geschützt**) → **More info** (**Weitere
   Informationen**) → **Run anyway** (**Trotzdem ausführen**). Once.

**Linux:** follows with the next version.

### 2. First start: the demo plant

At the first start the Explorer offers a **2-hour session on our simulated plant** (the UNS-as-Code demo broker): a factory with
injection moulding and CNC machines, an ERP, a quality system and live machine data.

![First start: one click for the demo plant](docs/images/01-first-start.png)

- Click **Activate** — that is all. No account, no password. This computer gets its own access key.
- The e-mail field is **optional**: only if you want notices about the demo and new versions. No sales contact; every e-mail has a
  link to unsubscribe, which deletes the address at once.
- After 2 hours the session ends and the Explorer says so. **Reconnect** starts the next one with one click.
- The demo plant is open until **31 December 2026**. The Explorer itself stays free, and your own broker works without any of this.

### 3. See the live data

**Topics** shows everything the broker carries, as a tree, with the newest value and how often it arrives. Values that belong to the
model are explained: the machine, the attribute, its unit.

![Topics: the live data as a tree](docs/images/02-topics.png)

Click a line to see its last values, the raw message and what the model says about it.

### 4. Understand the plant

**Model Explorer** shows the plant as the model describes it: the ISA-95 equipment hierarchy from the enterprise down to each
machine, every class with its properties and relationships, the instances of the plant, and which system delivers which value.
The demo plant's model has 99 classes with 1,263 properties and 524 relationships, and 128 instances.

![Model Explorer: the plant and one machine](docs/images/03-model-explorer.png)

The model comes from the plant's UNS-as-Code over the same broker as the data; the Explorer opens it by itself at the first
start — no git, no extra access. **Gaps** shows where the model and the live data disagree; **Follow** follows one
order or lot through the systems.

### 5. Ask Claude: Compare

Open **MCP / Claude**. Three tabs:

| Tab | What it is for |
|---|---|
| **Compare** | The same question to Claude twice — without and with the plant context. |
| **Readiness** | Checks this computer before a run, and offers a fix for whatever is missing. |
| **Set-up** | Connects Claude Desktop to the Explorer. |

**First: Readiness.** Each line is green when that part is ready. A red line has its fix next to it; the buttons below install or
sign in to what is missing. While something is missing, the tab shows a red dot.

![Readiness: everything Compare needs, each with its fix](docs/images/04-readiness.png)

| Check | Needed for | If it is missing |
|---|---|---|
| Claude Code | the live run side by side | **Install Claude Code…**, then **Sign in to Claude Code…** with your Claude account |
| Python 3 | Claude for Manufacturing's calculations | install Python 3 from [python.org](https://www.python.org/downloads/) (tick *Add to PATH*), then **Check again** |
| MCP server | all ways | runs by itself inside the Explorer |
| Model | all ways | loads by itself (Connect → Model) |
| Broker | all ways | the demo plant (step 2) or your own broker |

**Then: Compare.**

1. Pick a question from the list — six ready questions, taken from the data of the plant you are connected to (see
   [below](#six-ready-questions)) — or type your own.
2. Click **Run both**.
3. The preparation shows step by step what each side gets. Then two Claude sessions start at the same moment with the same question.
   On the **left**, Claude gets the data as Claude for Manufacturing reads it today (see [below](#both-sides-use-claude-for-manufacturing)).
   On the **right**, Claude also has the UNS-as-Code context layer.
4. Watch both answer live, with the tools each one uses.
5. **Present ⛶** shows the stage full screen, for a meeting or a screen share (Esc ends it).

![Compare: both answers side by side](docs/images/07-compare-live.png)

Below the answers, the **evaluation**: the core facts of the case — the machine that ran, the lots and inspection lots with their
decisions, good and scrap, the nonconformance reports, the lot and order the question asks for — taken from the ISA-95 work record by
a fixed rule, and for each answer whether it states them (✓/✗). Every ID an answer names is checked too; a made-up one is shown. No AI
grades.

### 6. Claude Desktop

No Claude Code? Compare also works in **Claude Desktop**:

1. **MCP / Claude → Set-up → Set up in Claude Desktop** installs the Explorer's extension in Claude Desktop with one click
   (Claude Desktop asks you to confirm *Install*).

   ![Set-up: Claude Desktop in one click](docs/images/05-setup.png)

2. In Compare choose **Claude Desktop · two windows** or **Claude Desktop · one after the other**. The page guides you: copy the
   question, ask it once with the Explorer's extension switched off in Claude Desktop and once switched on. The Explorer shows Claude's calls to its tools
   live while you ask.

   ![Compare in Claude Desktop, one after the other](docs/images/06-compare-claude-desktop.png)

### 7. Your own broker

**Connect** → enter the address of your broker:

- **NATS** `nats://`, `tls://` or `wss://` — user/password, an access key, a `.creds` file, a CA file
- **MQTT** `mqtt://` or `mqtts://`
- **Kafka** `kafka://` — Avro through a schema registry

Saved connections keep their passwords and keys encrypted in this computer's keychain. With your own model (a folder or a git
repository in the UNS-as-Code format) the Explorer explains your topics the same way.

---

## What Compare shows, in detail

### Both sides use Claude for Manufacturing

Both sessions work with Anthropic's
[Claude for Manufacturing](https://github.com/anthropics/claude-plugins-official/tree/main/plugins/claude-for-manufacturing) plugin
(Apache-2.0, shipped unchanged — see [NOTICE](NOTICE)). The only difference between the two sides is the plant context:

- **Left — as Claude for Manufacturing reads data today:** the ERP queried by the number in the question (as its ERP connector
  does), and the shop-floor systems — MES, quality, warehouse, historian — as an export of the case's period, as the plugin designs it
  ("file-only is the designed path"). Each system keeps its own names (the ERP calls a machine `sgm-04`, the machine itself
  `sgm-004`). Claude searches and joins by itself; nothing is pre-searched, nothing comes from the plant model.
- **Right — with the UNS-as-Code context layer:** the same systems, plus an ISA-95 work record of everything tied to the case (resource
  context, process context, Use Cases), plus the UNS-as-Code skill (the working rules) and the Explorer's tools: one
  identity per machine across all systems, the relations between order, operation, lot and inspection as ISA-95 describes them, the
  limits from recipes and machine settings — each answer with the model file it rests on, and what the model cannot answer named as
  unknown.

### Six ready questions

One question per Claude for Manufacturing skill, built from what the connected plant currently holds:

| Question | Skill | What it tests |
|---|---|---|
| 8D report (D2–D4) for an order | `root-cause-capa` | on which machines the order really ran, which lots and inspections belong to it |
| Nonconformance report for a rejected inspection lot | `ncr-writeup` | lot, order and machine joined, against which requirement |
| A lot traced backwards | `inspection-to-capa` | lot → operation → order, planned vs actual |
| A stopped machine | `breakdown-diagnosis` | last signals, the running order, its limits (asked only for a machine whose status says it is not running) |
| The morning report | `morning-plant-pulse` | orders, output, deviations of the last shift — computed by the plugin's own engine |
| Machine names across systems | `data-consolidate` | which names mean the same machine, and on what basis |

All answers use one frame — **short answer · facts (with source and how each is linked) · what cannot be answered** — so the two
sides can be read side by side.

### The calculation runs for real

Claude for Manufacturing computes the morning report with its own script, which recognises an export by its column names. The
systems' raw exports carry their own names, so on the left the engine recognises nothing and Claude counts by hand. On the right the
Explorer adds four files in the engine's format — production output (summed per order, shift and day, as the engine reads it), orders,
plan and machines, each machine named by its model id.
Which model attribute fills which column is declared in one file (`cfm-bridge.json`) and checked against the model at every run; an
attribute the model lacks is reported, never invented.

### What the two sessions may do

- read the files of their own folder;
- run Claude for Manufacturing's own three scripts (`plant_setup.py`, `pulse_compute.py`, `render_short.py`) and the Explorer's
  read-only `compare_columns.py` (one column against another in one file) — nothing else;
- the right side also asks the Explorer's tools.

No other program, no shell command, no writing outside their folder, no web. A refused or timed-out call is counted in the head of
that side, with its reason. The Explorer never sees your Claude login, and nothing of a run is recorded.

---

## Questions people ask

**Does the Explorer change anything in my plant?**
No. It never publishes, never creates Kafka topics, never commits Kafka offsets and never writes to the model. It reads, like a
visitor with a notepad.

**Where does my data go?**
The Explorer itself keeps everything on this computer. It asks GitHub at start whether a newer version exists (can be switched off).
When you use **Compare** or Claude Desktop, the questions and what Claude reads to answer them go to Anthropic under *your* Claude
account and its terms — as with any use of Claude. The MCP server the Explorer runs for Claude listens on this computer only
(`127.0.0.1`).

**What does it cost?**
The Explorer is free and open source (Apache-2.0), also for companies. Compare needs a Claude account (Claude Code or Claude
Desktop); its use counts against that account.

**Do I need the demo plant?**
No. It is there to try the Explorer without a broker of your own. Your own broker connects without activation and without an end date.

**Is my e-mail used for sales?**
No. It is optional, used only for notices about the demo and new versions, and deleted at once when you unsubscribe.

**Which systems are supported?**
Windows 10/11 (64-bit). Linux follows with the next version. Brokers: NATS (with JetStream), MQTT, Kafka (with Avro).

### In a company network

The Explorer uses the proxy and the certificates Windows has — the same way as Edge or Chrome on that computer. If your company
only lets approved sites through, ask your IT to allow **HTTPS on port 443** (the demo plant uses a WebSocket on the same port) to:

| Address | What for |
|---|---|
| `keys.uns-as-code.com` | **Activate** — the 2-hour key for the demo plant |
| `nats-demo.uns-as-code.com` | the demo plant (WebSocket); also the second address for **Activate** |
| `api.github.com` | the check for a new version (optional, can be switched off) |

Your own broker in the plant network is reached directly when Windows sends that address past the proxy (the exceptions in the
proxy settings). **Compare** runs your own Claude Code: it needs to reach Anthropic from this computer as well — set up as for any
use of Claude Code behind a company proxy (Claude Code's documentation on corporate proxies).

---

## Words used here

| Word | Meaning |
|---|---|
| **Unified Namespace (UNS)** | One central place where all systems of a factory publish their data, each value under a name (a *topic*). |
| **Broker** | The software that runs this central place — NATS, MQTT or Kafka. |
| **Model / UNS-as-Code** | A written description of the plant in files: which machines exist, what each value means, which system delivers it, how things relate. The Explorer reads it to explain the data. |
| **ISA-95** | The international standard for how production data is structured (orders, operations, equipment, material, quality). |
| **Claude Code / Claude Desktop** | Anthropic's Claude as a program on your computer. |
| **MCP** | The *Model Context Protocol*: the way Claude asks a program — here the Explorer — for information. |
| **Plant context** | What the model adds: one name per machine, the relations, the limits, and what is unknown. |

---

## Read only

The Explorer never publishes, never creates Kafka topics, never commits Kafka offsets and never writes to the model. Passwords,
access keys and tokens stay inside the app and are stored only encrypted, by the system keychain.

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

- **What is signed:** the Windows installer and the Windows app of each release on the
  [releases page](https://github.com/TobiasLante/uns-as-code-explorer/releases). Nothing else is signed.
- **How it is built:** by the GitHub Actions workflow of this repository, from the tagged source. The Windows build of the release adds
  one data file at build time: the activation code of the public demo plant, taken from a repository secret. It only lets the app ask
  for a 2-hour key for the demo broker; it is no program logic. Without it the same source builds the same program, which then connects
  to your own broker.
- **Team and roles:**
  - Committers and reviewers: [Tobias Lante](https://github.com/TobiasLante). A change from anyone else is reviewed before it is merged.
  - Approvers: [Tobias Lante](https://github.com/TobiasLante). Every signing request of a release is approved by hand.
  - All of them use multi-factor authentication for GitHub and SignPath.

## Privacy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person
installing or operating it. What it sends, and when:

- **Your broker and your model:** the connections you set up (NATS, MQTT, Kafka, HTTP; the model's git or broker). Nothing else is sent there.
- **Demo activation** (only in the release build, only when you start a demo session): the activation code, a random install id, the app
  version and the operating system to `keys.uns-as-code.com`. Your e-mail address only if you enter it and tick the consent box.
- **New version check:** one request to GitHub's releases API at start and every 6 hours; it can be switched off in the app.
- **Compare with Claude:** runs Claude Code on your computer with your own Claude account; what Claude Code sends is governed by
  Anthropic's terms.

## Licence

Apache-2.0 — see [LICENSE](LICENSE) and [NOTICE](NOTICE). Claude for Manufacturing is © Anthropic, Apache-2.0, shipped unchanged.
