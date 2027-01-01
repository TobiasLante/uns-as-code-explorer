# Changelog

## 0.3.14 (2027-01-01)
- **The demo plant stays open until 1 February 2027.** Nothing to set up: the next session shows the new day.
- **The Christmas decoration is gone.**
- **The first start connects.** On computers whose network or virus scanner inspects encrypted connections, the Explorer did not connect to the
  demo right after the activation, only after it was started again. It now connects at once.
- **The second button connects too.** The e-mail is optional, but "Later" left the Explorer without a connection. The button is now called
  "Without e-mail" and connects. "Connect" also gets its key by itself when there is none yet.
- **A quick second click shows the right thing.** In the Model Explorer, Topics and Follow, the late answer of the first click could replace the
  second one's.
- **No false gap in the comparison.** Where the ERP books a machine's confirmations under another name, the comparison said that not all orders had
  come, although all orders of the period were there.

## 0.3.12 (2026-12-26)
- **The evaluation counts more fairly.** "14,310 good parts, 154 scrap parts and 0 rework" speaks of parts and no longer counts against the number
  of inspection lots sent to rework. "7 rejected, 12 sent to rework, the rest accepted" states the accepted lots, and "nonconformance reports"
  counts like "NCR". "Only one of the 30 inspection lots names this lot" states one lot.
- **Close stays in sight.** In a small window a long "What's new" hid its own buttons.
- **A short line for the machine signals.** Above the answers stood the name of every signal without a message. The line now says how many there
  are; the notes file of the comparison names them.
- **The window stays responsive while a large record is joined.**

- **No records missing after a short interruption at the start.** When one request failed while the broker's history was read for the first
  time, the records behind it were left out without a word. The app now asks again and goes on where it stopped. What still cannot be read is
  noted.
- **Compare no longer waits for a busy disk.** The records of a period were read back one by one while the window stood still; they are now read
  beside the app. A plant with very many topics no longer holds the window either.
- **Machine signals are no longer missing on one side.** When UNS-as-Code was slow to answer, the comparison went on without the machine signals
  on the right side and did not say so. The app now waits longer, asks once more, and the preparation says how many rows came and what is
  missing.
- **Compare counts IDs more fairly.** An order written in a clear short form ("…202612251415.10") counts as named, as it already did in the
  evaluation. A description of how numbers are built ("CH-sgm-05-date-hour-sequence") is no longer called a made-up ID.
- **Libraries updated** (claude-for-manufacturing 1.0.3, Capacitor 9).

## 0.3.8 (2026-12-25)

- Compare, machine that stopped: the note "the work record holds 15 of the 41 production orders" was wrong. The work record holds the orders
  that ran in the period asked for; the app compared it with every order the machine ever had. It now compares the same period.
- Compare, evaluation: the decisions of the inspection lots count as stated when an answer breaks down all lots of the order ("152 inspection
  lots: 132 accepted, 11 rework, 9 rejected"), also when another row counts a part of them. An answer that says which one of several
  inspection lots names the lot in question has stated their number.
- Gaps: while the broker is still being read, a source not seen yet is a note, no longer a red "IT sources send nothing".

## 0.3.7 (2026-12-25)
- **The evaluation reads an answer more fairly.** A lot named with its decision counts, also when the same answer breaks down the inspections of
  the whole order. A machine an answer only guesses ("probably sgm-01") no longer counts as named.
- **The morning report's work record says what it is.** A site's record holds questions for the whole site and no single records; an answer
  took that for "came back empty".
- **The window no longer freezes while the records of a large plant are loaded and sorted.**
- **Tool names that do not fit end with "…"** instead of in the middle of a letter, and the badge names the day the Special Edition ends in a
  narrow window too.
- **A busy plant hub is named in plain words** in the preparation line.
- Everything of 0.3.6 (below), which was not published on its own.

## 0.3.6 (2026-12-24)
- **The breakdown question compares the same 48 hours on both sides.** The ERP queried by the machine also gives the confirmations after the
  stop; they were counted as missing from the work record, and the page said the record was not whole. The export recipe now names both
  numbers.
- **The order a machine stopped on is the one that ran before the stop,** not the next order that started half an hour later. The question
  now asks for its order number.
  An answer that names the running order by its article ("the new order is for article …, status Running") counts as well.
- **The morning report's period is read to its end on a busy broker.** One request the broker answered too late ended the read with no
  records; it is now taken up again where it stopped.
- **The window no longer freezes for a second while the exports are written** to a busy disk.
- **The status line at the top right is shown whole in a narrow window;** the broker's name was cut at the edge.
- **An answer begins with its short answer.** A sentence about the work itself before it is left out.
- An export file that cannot be opened no longer leaves an empty folder behind.
- 0.3.5 was not published; its changes are in this version.

## 0.3.5 (2026-12-24)
- **The model's gaps belong to the broker you are connected to.** After connecting to another broker or loading another model, Claude's
  `model_gaps` could still give the gaps of the one before, for up to two minutes. The Gaps tab and Claude now share one result, and it
  is dropped with the connection.
- **"The broker is full" is shown again when the server closes the connection at once.** A server that refuses a login gives its reason
  and closes; when the close arrived first, the app showed only "read ECONNRESET". It now asks the server once more and shows the reason.
- **The evaluation of a Compare reads the answers more exactly.** A rate or a share beside the word ("5 of 12") no longer cancels a
  decision count that was stated correctly; a small number counts only beside its noun, not anywhere in the text; an ID that stands in the
  files a side was given is no longer called made up.
- **The 8D question asks for everything that is scored:** the decisions of the inspection lots and the good and scrap totals.
- **The answers to your questions stay yours.** The app now receives the broker's answers under the name of its own access key, so a broker
  can keep each visitor from reading the answers meant for another. A broker that shows a visitor only the plant's subjects is read as well.
- **A short outage during the first scan no longer leaves the plant empty.** The app asks for the broker's streams again instead of
  ending the scan with nothing read.
- **The check of both Compare answers no longer holds the window** on a large work record; it now runs in short steps.
- **A comparison that fails while it writes a large export** (a full disk) no longer leaves the half-written file and an open file behind.
- **Build tools and one library updated** to close known advisories.
- 0.3.4 was not published; its changes are in this version.

## 0.3.3 (2026-12-07)
- **Compare no longer holds the app on large orders.** Preparing an 8D order, following an order through its job orders, lots and
  inspection lots, and reading the machine keys of a session went through every record in one pass; on the demo broker that held the
  app for more than a second. These steps now let the app breathe while they work.
- **Both answers of a Compare read the same records.** The plant lane and the export lane now take one snapshot of the session's
  records, so a record that changes during the preparation can no longer give the two answers different numbers.
- **The export lane takes its systems from the Use Case.** A work record cut short by the plant's server left the export lane with no
  system and an empty notes file; the systems now come from the Use Case's specification. No empty notes file is written.
- **A breakdown question reads the 48 hours before the stop** (or the last 48 hours for a running machine), not the machine's whole
  history.
- **The evaluation of the answers is stricter and fairer.** A decision count counts only when the number stands with its decision
  word; a shortened series of NCR numbers ("…T1738 and …T1821") is read as stated; an incomplete work record gives no "last order" of
  a stopped machine, and the preparation line says what is missing and why.
- **The header and lane badges wrap instead of being cut**, and a query the plant's server did not answer in time is told apart from
  no server at all.
- **The recipe search's example comes from your data**, not from our demo plant.

## 0.3.2 (2026-12-03)
- **The demo plant connects again after the 2-hour session, without a restart.** In a company network that checks encrypted traffic
  with its own certificates, 0.3.1 accepted the demo plant's connection only for the one certificate the browser had checked at the
  first connection. When the session ended after 2 hours and the app connected again, the company's network could show a newer
  certificate for the same address (these networks renew theirs), or the laptop was in another network by then — the connection was
  refused, whatever one did, until the app was started again. The app now asks the browser again in that case and connects when the
  browser accepts the certificate; a certificate the browser refuses stays refused.
- **Through a proxy, too.** Where Windows names a proxy, 0.3.1's connection to the demo plant went through it without the browser's
  verdict; it now goes through the proxy with it.

## 0.3.1 (2026-12-02)
- **Works in company networks.** Up to 0.3.0 the app went out on its own way, past the company's proxy and its certificates: behind a
  proxy or a firewall that inspects TLS, **Activate** ended with "The key service cannot be reached right now", the demo plant did not
  connect and the update check found nothing. The app now goes out as the browser does — through the proxy Windows names for each
  address (settings, PAC script, exceptions) and with the certificates of the Windows certificate store. Tested with a proxy that is the
  only way out and that opens every TLS connection with its own root certificate: activation, update check and the demo plant go through
  it; a broker Windows sends past the proxy is still reached directly. The addresses an IT department may need to allow are in the README
  ("In a company network").
- **Activation goes the browser's way.** Activate and the update check now use the network stack of Chrome/Edge inside the app: where
  the browser on this computer reaches the internet, the activation does too (the Windows certificate store, the proxy and its
  sign-in). When it still fails, the message names the reason (for example a certificate or a proxy sign-in) to give to your IT.
- **The demo plant connects where the browser accepts the connection.** On a computer whose company checks encrypted traffic with its
  own certificates (TLS inspection), the chain it hands out can hold a certificate the app's own check refuses (for example an expired
  one the browser routes around). The app now takes the browser's verdict for its own connections: a server certificate the browser
  validated for that address is accepted, any other stays refused. A connection that still fails names the reason.
- **Security: two libraries updated.** cross-spawn 7.0.6 → 7.1.2 (critical, GHSA-ghv9-86vm-4v8m: command injection on Windows when a
  batch file is started) and ws 8.22.0 → 8.23.1 (high advisory for 8.0.0–8.22.2). Both were in 0.3.0; please update.

## 0.3.0 (2026-11-30)
- **The Model Explorer shows the model in three layers.** Every class of the model, sorted the way people think about a plant: Use Cases (what it is for), Process context (how it connects) and Resource context (what exists). A click on a class lights it and everything it connects to in every layer; beside it the links are told in words. A switch shows the same classes the way the norm sorts them: ISA-95 by part, ISA-88, and the extensions the norm does not have.
- **A question walked through the model.** Pick a question (8D for a production order, trace a material lot, a machine in a time window …): its classes light up as an orange path, and the panel tells the path step by step — where it starts, how each class is reached, which records and signals it reads.
- **A class with its file.** Each property shows its type and the ISA-95 / B2MML path the model maps it to (or that the norm has no place for it); a second tab shows the class's file as it is in the model git.
- **Process context and Use Cases.** All recipes of the site — article × machine class, version, active or parked with the reason — and each set-point band with where its tolerance comes from (drawing, norm, process estimate). The work records show what a question collects from its anchor and from which system.
- **An instance in full.** A machine with what the plant files say about it: its limits, the recipes that can bind on it and the work records that use it.
- **Which model you see.** The head names the model state UNS-as-Code serves — branch, commit, date and site (UNS-as-Code 0.9.0 and later).
- **Compare no longer holds the app.** The records and topics stay sorted as new ones arrive, preparing a comparison runs in steps, checking the answers looks each name up instead of reading every record, and the app keeps each topic in fewer pieces (about 14 instead of 30 objects), so the memory clean-up has much less to walk through. Measured on the demo broker with six questions in one session (about 172,000 topics): the longest pause fell from 44 s (0.2.24) to under 0.9 s, and the app peaked below 0.8 GB instead of about 2 GB.
- **The evaluation reads the answers as they are written.** For a stopped machine it expects the order the ERP shows as running; an NCR counts as named when the answer names the inspection lot it records.
- **The check of the answers waits for its work record.** When the plant's server is busy and the work record does not come in time, the Explorer asks again and checks both answers once it is there; if it never comes, the pane says why. The preparation line then says the record came after the answers.
- **Answers in Compare stay with the plant.** They no longer talk about refused commands or ask for permission; a figure that could not be computed is named with the data it would come from.
- **The MCP / Claude tab shows the connection as it is.** Its checks are read again as soon as the broker connects or a model is loaded, instead of up to 15 s later.
- **The header names the key first** (2-hour key, personal key), so a narrow window still shows it; the full line is in the tooltip.

## 0.2.24 (2026-11-27)
- **Compare prepares faster.** Collecting the systems' exports for a comparison no longer blocks the app. Known issue: while Compare answers its questions the app can still pause for seconds and use about 2 GB of memory — the fix is planned for 0.3.0.
- **Answers in Compare read like a report.** Both sides begin with the short answer, name the system a fact comes from (ERP, QMS …) instead of files or scripts, and say in plain words what could not be found — never an error message.
- **The Model Explorer fits narrow windows.** At about 1000 px its head and tool row wrap instead of running past the window.
- **Updates are found.** The app checks every 6 hours whether a newer version is out, and a release candidate hears of the final version.
- The 8D example asks for the nonconformance reports the evaluation scores; an ID written short still counts.

## 0.2.23-rc5 — release candidate (2026-11-26)
- **Compare no longer weighs down the computer.** On the demo a comparison took up to 2.3 GB of memory and could stall the whole computer; now about 1.4 GB, and the app stays responsive while it prepares. The live view keeps only what the broker publishes (no longer what is sent to other users), each message holds only its own bytes, the records of a period go to disk while they are read, and large exports are written line by line.

## 0.2.23-rc4 — release candidate (2026-11-26)
- **The setup has the demo too.** The Windows setup now starts like the zip: one click on Activate for the demo plant, no login until 31 December 2026, the e-mail optional.
- **The e-mail field is always there** — also when this computer was activated before.
- **A broker without a model says so plainly**: what it needs (UNS-as-Code 0.8.1 or newer) and what works instead (the demo, or your own model folder or git).

## 0.2.23-rc3 — release candidate (2026-11-26)
- **The model comes over the broker.** The Explorer reads the plant model from UNS-as-Code over the broker it is connected to (UNSaC 0.8.1) — no git, no GitHub access. A model saved by an earlier version opens the same way.
- **Figures over a period come whole.** A period query asks UNS-as-Code for its longest scan; two days of confirmations come complete, where they stopped after 20 seconds before.
- **A side that ends early says why** — also when Claude Code was ended from outside; its answer is called cut.
- The historian export of a machine that stands now runs to now.

## 0.2.23 — beta (2026-11-24)
- **Compare, said openly: "Claude for Manufacturing (Export)" against "Claude for Manufacturing + UNS-as-Code".** The same plugin, model and question on both sides; only the way the data reaches Claude differs. The left side gets the data as Claude for Manufacturing reads it today (Anthropic's plugin: the ERP through its connector, queried by the number in the question; the shop-floor systems — MES, QMS, WMS, historian — as an export of the case's period); Claude searches and joins them itself, nothing is pre-searched and nothing comes from the plant model. The right side asks the UNS-as-Code context layer: an ISA-95 work record of everything tied to the order, lot or machine, each tie with the relation that proves it, gaps said as gaps. Under each answer: what that side was given.
- **An evaluation below both answers.** The core facts of the case come from the work record by a fixed rule — the machine that actually ran (by any of its names), the number of lots and inspection lots with their decisions, good and scrap, and the case's nonconformance reports (NCR) — and each answer is checked for them (✓/✗), plus the IDs it names that exist nowhere. An ID written short ("NCR-AUTO-…T1947") counts; a sentence that denies or only supposes an NCR does not. No AI grades.
- **Large orders.** An order with thousands of lots and hundreds of inspection lots is one work record of many pages: it is fetched once and kept for the run, not again for each question Claude asks. Each file the context side gets says that every row belongs to the case, of which ISA-95 type and by which path (an NCR through the inspection lot it records).
- **The morning report covers its period on both sides.** The confirmations are read over the period the work record sums (since yesterday 00:00 in the plant's zone), not only what the Explorer had loaded — to the end of the period: reading a period is bounded by its size, no longer by the one-minute limit of a newest-first read, which cut the night shift short on the export side. A period that still does not come whole is said in the preparation.
- **Several questions in a row.** A new question empties both sides and shows its preparation step by step (the second question showed the first one's answers while it prepared). A question once shown stays the question of its skill — newer data no longer swaps it between the pick and Run both. A period read for a comparison goes into its exports only and is freed afterwards: six questions in a row no longer run the app out of memory. Questions without fixed core facts (morning report, machine names) say so instead of showing an empty score. The Windows setup carries the skill again (it was dropped from the build on Windows). The head shows the release candidate.
- A side that ends early says why. The connection between Claude Code and the Explorer's tools no longer drops after a pause.
- **The activation comes first.** At the first start of a download with an activation, its window — with the optional e-mail for notices — is no longer covered by What's new.
- **A slim view.** One row: the question and Run both. After Run the preparation shows step by step with its time, then one line. Two equally wide sides, the answer at full height, one scrollbar. Present fills the screen (Esc ends it). There is no plant-context switch any more: the context is always on (Claude Desktop switches its extension itself).
- **The context layer first.** The Explorer's tool work_record answers with the record's head (counts per ISA-95 type, five keys each) and gives the entries per type a page at a time; Claude is told to ask it first for 8D, NCR, lot trace, breakdown, morning report and machine names. A planned machine is checked against its pool through the class tree; aliases recorded on a machine (core 6.6.0) resolve.
- **Complete instead of the newest 20 000.** Where the broker carries the UNS-as-Code pointer index, the Explorer reads everything that names an order, a machine or a record — through the index, all of it. Without an index it reads by time window (from the order's own start). Follow and the Model Explorer use the same. The status line shows the index.
- **Claude gets the model's own findings first**: devices that send but that the model does not know, machines that send nothing, programs without a recipe; whether a planned machine fits its routing; the machine's state, program and tool at the time a part was made.
- **With the plant context never less than without**: matches by value are given as lists, an order's confirmations are summed per machine with their reasons, a record's fields (such as a lot's creation time) come back, and the limits are the recipe and settings versions in force at the time.
- The 8D example is an order that ran and has a rejected part.

## 0.2.21 — beta (2026-11-19)
- **Compare: the same question, with and without the plant context.** MCP / Claude has three tabs: Compare, Readiness, Set-up. Compare asks one question twice; both sides use Anthropic's Claude for Manufacturing plugin — the left one on the systems' raw exports, as in a plant today, the right one with the UNS-as-Code plant context (the unsac-context skill and the Explorer's tools). Three ways: live side by side (two Claude Code sessions on this computer), or in Claude Desktop in two windows or one after the other. Six ready questions, one per Claude for Manufacturing skill, come from the loaded data; both sides answer in one frame — short answer, facts with source and how they are linked, what cannot be answered. Each side has a Copy button. Nothing is recorded.
- **The plugin computes.** With the plant context the morning pulse's engine reads the plant's output, orders, plan and machines (each machine by its model id) and computes its figures; the sessions may run only the plugin's own three scripts.
- **Readiness** checks Claude Code, Python (on Windows `py -3`, not the Store's placeholder), the MCP server, the model and the broker — each missing piece with its fix as a button. Refused or timed-out tool calls are counted in the head of each side, with the reason.
- **Claude's answers from the Explorer's tools come within time**: a question that needs records from the broker waits at most 25 s; what is still loading is named.
- **Demo access without registration.** A download with an activation gets its own key at the first start — a 2-hour session, renewed with one click; an e-mail only if you want notices (no sales). The key in use is shown in the status line. The Explorer itself stays free and open source (Apache-2.0).
- **A full demo broker is said in plain words**, at once, also on the first connect. The NATS connector runs on nats.js v3.
- Windows: the setup shows next to its progress bar which step runs. "What's new" opens on Windows too.
- A little winter decoration until 6 January.
## 0.2.19 — beta (2026-11-18)
- **MCP server for AI agents (read only).** `uns-explorer mcp` answers an agent (Claude, any MCP client) from the plant's UNS-as-Code model and its broker, nothing else: resolve a machine name from any system, an element and its place in the plant, the records joined to a machine, follow a record along the model's relations, the limits in force (recipe and machine settings with their owner and how binding each band is), check an ISA-95 edge, the history of a record, and one call for a whole production order (plan, the machines it actually ran on, material lots, inspection lots). Every answer names the model file and the ISA-95 relation it rests on, and says what the model cannot answer and why. It never writes — not to the broker, not to the model git. `--replay` reads a recording instead of a broker.
- **element_id joins both sides.** From UNSaC 0.7.2-j the edge writes the element path (`factory.werk1.sgm.line-a.sgm-004`) into its messages and every business record carries the element it names. The Explorer joins over that value where it is there, and over the model's name table where it is not (older recordings); the record says which.
- **Versions of a record.** The broker keeps the versions of a record (from 0.7.2-j up to 100). The record detail lists them: when, what changed (e.g. the planned machine sgm-004 → sgm-005), with the daily re-sends of an unchanged record folded.
- Machine joins count the code-list values of all their records (e.g. the decisions of the inspection lots), not only the newest ones shown.
- The model chosen at the start is no longer replaced by the model of last time when its git answers late.
- The connector counts records, not messages, so a record with several versions no longer shows as "read in part".
## 0.2.18 — beta (2026-11-17)
- **The Model Explorer no longer stalls each second.** Its mappings (which attributes the broker delivers right now) walked every record on each refresh — on the demo broker about 30,000, 90–190 ms every second. The Explorer now keeps the attribute names per source while records arrive, and what comes from the model alone is worked out once per model: 4 ms (at most 16 ms).

## 0.2.17 — beta (2026-11-17)
- **The Explorer no longer freezes on Gaps.** On a big broker (the demo broker: about 30,000 records) the Gaps page held the app for about a minute, and again every 15 seconds while it was open — Windows showed "not responding". Gaps now checks each record only for the links its model declares, and what is read from the model is read once per model, not once per record. On the demo broker Gaps answers in about a third of a second (was up to 59 seconds); the app is never held longer than about 0.4 seconds.
- The status line no longer sorts every topic each second to count them.

## 0.2.16 — beta (2026-11-16)
- Model Explorer · Entities: a node is named by its code — the part of the element path the broker subjects carry from core 6.2.0 — with its id beside it when the two differ.

## 0.2.15 — beta (2026-11-14)
- **One TESTS link per inspection lot, as in the knowledge graph.** From core 6.2.0 a source edge can name alternatives in priority order (`firstOf`): per record the first alternative with a value draws the one edge. The QMS inspection lot tests its quant, else its material lot, else its article. The Explorer showed three TESTS links per inspection lot (one per reference); Follow now shows the one link the graph draws, also from the other side: a material lot lists only the inspection lots that test the lot itself. Models without `firstOf` show as before.
- Model Explorer: the edges of a source list each alternative with its place ("alternative 2 of firstOf"). Gaps checks the column of every alternative like that of a plain edge; an alternative that points to a machine (`element_id`) joins records to the machine like a plain edge.

## 0.2.14 — beta (2026-11-11)
- **Follow loads what it misses from the broker.** On a big broker the Explorer holds only part of the records (the demo broker has 160,000 customer orders). When a link points to a record that is not loaded, Follow now asks the broker for exactly that record, by its id, in the current and the previous subject form, and goes on from there (an order, then its customer). On the demo broker, in a sample of 100 QMS inspection lots, Follow now finds the order for 100 instead of 71. One Follow takes about a quarter of a second. Works on NATS, the tablet included. MQTT and Kafka are unchanged.
- **Security (audit of 0.2.14, rc2).** A model git can no longer make the Explorer write to a broker: every subject filter is checked before it is sent (line breaks, control characters, blanks and empty parts are refused). Opening a model link can no longer delete folders: the clone folder is named by a hash of the link and stays inside the Explorer's cache, and a failed clone removes only what it created. A git token is sent only to the https address it was entered for.
- Secrets stay inside the app: the page never sees a stored password, access key or token (it shows "stored"), and a stored secret is used only for the broker address or model origin it was saved for. A login written into an address is refused; a warning shows when credentials go over a connection without TLS.
- Desktop: **Electron 45.3.1**. The page loads from the app's own `app://` address, only that one page, with a strict content security policy, no DevTools and no permissions in the packaged app; Electron's fuses are set (no Node mode, no inspector, asar integrity). Linux: the desktop entry asks once for sudo, so the app runs inside the operating system's sandbox.
- Tablet: the access key is encrypted with a key in the **Android Keystore**, and app data is no longer part of Android backups or device transfers; only `wss://`. Before this version the tablet kept the key only encoded, not encrypted: a key stored by 0.2.12–0.2.14 is removed once — enter it again — and keys used on a tablet before should be renewed.
- Kafka: the Explorer never creates topics. Follow asks the broker for at most 100 records per step. A busy or hostile broker can no longer fill the memory (a scan deadline and limits).

## 0.2.13 — beta (2026-11-11)
- **Follow links the data in both directions.** From a production order you now reach its customer order, article, BDE confirmations, material lots, segment requirements and responses, QMS inspections — and on from there. Every link says what it rests on: **edge** (the source declares it), **relationship** (a relationship of the profile), **model target** (the property names its target) or **by value** (the model names no target; the value is the key of those records — shown, marked orange). A chain line says how many records of which kind were reached; long lists show 5 cards per kind, the rest behind "+n more".
- Follow reads the reference targets of the coming model release (contract `refTargets`, `refStatus.targets / targetBy / relationship / direction / external`), abstract targets (Machine, Tooling) stand for their concrete kinds.
- **Gaps** reads topics in the previous subject form of the model (from the model git history) as such — a note per source with the last time seen, no longer "topics the model does not know". After the scan the Explorer asks the broker for every IT source it did not see (a small kind can fall between the scan's samples) — "sends nothing" is said only for what the broker was asked for; a source neither seen nor asked is "not seen".
- Tablet: a tap no longer lights up the lines of a card that comes to lie under the finger.

## 0.2.12 — beta (2026-11-11)
- **Android tablet app** (first: Samsung Galaxy Tab S8, landscape): the desktop Explorer 1:1 — Connect, Topics, Model Explorer with the map, Follow, Gaps. Brokers over a websocket (NATS `wss://`, MQTT `wss://`), the model from its git URL (kept on the tablet). Not on the tablet: Kafka, `tls://`/`nats://` direct, creds and CA files.
- Model Explorer · Profiles, also on the desktop: the "documented exception" note is one line (tap to open), filters, legend (behind a button) and zoom in one row, **⤢ large** shows the map over the whole window with the profile panel over it (× closes); the map reaches down to the foot. A tap or click on the empty map drops the picked profile. Two fingers zoom the map; a finger never edge-scrolls.

## 0.2.11 — beta (2026-11-11)
- Model Explorer · Profiles: the relation lines stay **behind** the cards also when a card is hovered or picked (0.2.10 brought them to the front then). The lines of the picked card are dark, the rest light; a faded card keeps its solid face, only its text fades.

## 0.2.10 — beta (2026-11-11)
- Model Explorer · Profiles: the relation lines lie **behind** the cards and are lighter while nothing is hovered or picked — the map is readable again. Hover or click a card: its lines turn dark and come to the front; a clicked profile keeps them after the mouse leaves the map (also after zooming).

## 0.2.9 — beta (2026-10-30)
- Joined records of a machine join on its **element_id** (the codes of the plant tree, e.g. `factory.werk1.cnc.line-a.cnc-002`), not on the name a source sent: every machine reference is resolved through the plant tree and `machine-identity.json` (ERP name, aliases). So the BDE confirmations with `cnc-002` and the operations with `cnc-02` are under the same machine.
- Every row says how it joined — `edge · ACTUAL_EQUIPMENT` (the source has an edge to the machine) or `refOnly · resolved` (a value the model keeps without an edge) — with what the source said next to it. A name the model does not know is "unresolved" in Gaps and joins nothing.
- The machine's header shows its element_id and every known name (bus, ERP, aliases, OPC UA machineName) with the evidence date of the identity map. The subject column names the record by its model entity (e.g. `BdeConfirmation`), the raw subject on hover.
- Entities: on core 6.0.0 the machines below a work center show again in the plant tree.
- The Model Explorer works with every model you open — a folder or any git address, any branch or tag; before, it worked only with GitHub branch next.

## 0.2.8 — beta (2026-10-29)
- Reads the next model generation (osf-schemas core 6.0.0 = standard 7.0.0, UNS convention 2.0.0) without the "older Explorer" banner: the ISA-88 batch profiles, machines as WorkCells of a ProductionLine, Tooling. The model of 27.10. is still read, with a note that it is older.
- A fixed value in a source (e.g. operations type = Production) counts as mapped and shows as "= Production"; before, the attribute looked unmapped.
- A code list of a source (e.g. order status offen → Waiting … storniert → Cancelled) shows under its attribute.

## 0.2.7 — beta (2026-10-29)
- Connecting is quick again: "Logging in", then "connected" within seconds — the Explorer no longer waits until it has read everything the broker holds. The Topics tab opens and shows the scan with its progress (stream 2 of 3, values read); the topics fill in while it scans.
- MQTT: the access key you were sent works for MQTT too — paste it into "Access key" (before, only "Password" worked and "Access key" gave "Not authorized"). The demo broker over MQTT: `wss://mqtt-demo.uns-as-code.com/mqtt`.
- The broker's own streams (names starting with `$`, e.g. the demo's MQTT sessions) are no longer read — waiting for them left the Explorer hanging for minutes.

## 0.2.6 — beta (2026-10-29)
- A broker with a very big stream (the demo: 690 000 business records) shows its history again right after connecting — before, the Explorer asked for the whole list of topics, the broker closed the connection and no history came at all. Every kind of record still gets its fair share of its newest values.
- On a busy stream the last value of every topic arrives (the demo's telemetry gave 39 of 93 before).

## 0.2.5 — beta (2026-10-29)
- On the demo broker every value the factory has sent in the last 30 days is there right after connecting — also sources that send only every 15 minutes or only on a change. A value the demo copied from the factory hub shows the time the hub stored it, not the time of the copy.

## 0.2.4 — beta (2026-10-28)
- Save on "UNS-as-Code demo" keeps your access key (only encrypted) — before, it said the name was built in and kept nothing. Save with an empty key field forgets it.

## 0.2.3 — beta (2026-10-28)
- The Explorer always opens on the demo broker `wss://nats-demo.uns-as-code.com` — also after an update over an older version; an old connection no longer fills the form.
- "UNS-as-Code demo" is always the first saved connection: one pick fills the form and empties the old creds and CA fields.
- Your access key for the demo is kept (only encrypted); from then on the Explorer connects to the demo by itself at start.
- An access key together with a creds file is no longer guessed: the Explorer says to empty one of the two.

## 0.2.2 — beta (2026-10-28)
- NATS access key: paste the one line you were sent into "Access key" — no creds file to copy to every computer. It is kept only encrypted by your system's keychain.
- The Explorer connects by itself at start to the connection that worked last time.

## 0.2.1 — beta (2026-10-28)
- NATS over a websocket: `ws://` and `wss://` URLs connect through the websocket (before, they ended in a plain connection to port 4222).
- The first start fills the connect form with the public demo broker `wss://nats-demo.uns-as-code.com` (NATS, no login, read only): one click on Connect shows a live factory.

## 0.2.0 — beta (2026-10-28)
- A window shows what changed after an update; tick "Don't show this again" and it stays closed until the next version.
- A cleaner light design in blue and orange; the start page shows just the three steps and where you stand.
- Kafka values in Avro: give the schema registry in the connect form.
- Several broker connections can be saved by name and picked again.
- A note when a newer version is available (can be switched off).
- A banner when the model is newer than this Explorer can read, instead of reading it wrong.
- Linux also as a .tar.gz that runs without FUSE and without root.
- A model folder is read at its own branch, with local commits.
- Windows: a setup that installs for your user only — no admin rights, the usual steps (welcome, folder, install, finish); the zip stays.
- NATS: a big hub no longer cuts the Explorer off (the history is read on its own connection); a lost connection comes back by itself, and the status bar says so in the meantime.

## 0.1.4 — beta (2026-10-27)
- The first start opens the public UNS-as-Code model on GitHub (osf-schemas, branch next, werk1): browse it without a broker.
- The Windows program carries the Explorer's logo (it showed the Electron logo before).
- One download link per system that always gives the newest version.

## 0.1.3 — beta (2026-10-27)
- New logo in the app (the topic tree with its circles), same as the program icon.
- First public release (Windows zip, Linux AppImage).

## 0.1.2 — beta
- A saved creds/CA file that is gone is taken from a defaults file next to the app.

## 0.1.1 — beta
- Two-column areas can be resized by mouse (double click: default), remembered per viewer; the head shows the version.

## 0.1.0 — beta
- Topics, Model Explorer, Follow (work order, decision) and Gaps over NATS, MQTT and Kafka; model semantics from a UNS-as-Code git.
