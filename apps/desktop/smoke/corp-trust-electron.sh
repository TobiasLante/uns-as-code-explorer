#!/bin/bash
# runs corp-trust-electron.ts in a container (QA runner image: xvfb, Chromium deps): a test CA in Chromium's NSS store only, a wss server
# for broker.corp-test on 127.0.0.1:8443 with a certificate of that CA. Usage (from apps/desktop): bash smoke/corp-trust-electron.sh
set -euo pipefail
cd /src/apps/desktop
apt-get install -y -qq libnss3-tools >/dev/null 2>&1 || (apt-get update -qq >/dev/null && apt-get install -y -qq libnss3-tools >/dev/null)
W=$(mktemp -d); cd $W
openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt -days 2 -subj '/CN=Corp Inspection Root' 2>/dev/null
openssl req -newkey rsa:2048 -nodes -keyout srv.key -out srv.csr -subj '/CN=broker.corp-test' 2>/dev/null
echo 'subjectAltName=DNS:broker.corp-test' > san.ext
openssl x509 -req -in srv.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out srv.crt -days 2 -extfile san.ext 2>/dev/null
# the other server: the same host name, a self-signed certificate Chromium never validated
openssl req -x509 -newkey rsa:2048 -nodes -keyout o.key -out o.crt -days 2 -subj '/CN=broker.corp-test' -addext 'subjectAltName=DNS:broker.corp-test' 2>/dev/null
echo '127.0.0.1 broker.corp-test' >> /etc/hosts
export HOME=$W/home; mkdir -p $HOME/.pki/nssdb; certutil -d sql:$HOME/.pki/nssdb -N --empty-password; certutil -d sql:$HOME/.pki/nssdb -A -t 'C,,' -n corp -i ca.crt
node -e '
const https=require("https"),fs=require("fs"),crypto=require("crypto");
const s=https.createServer({key:fs.readFileSync("srv.key"),cert:fs.readFileSync("srv.crt")},(q,r)=>{r.writeHead(200);r.end("ok")});
s.on("upgrade",(q,sock)=>{const a=crypto.createHash("sha1").update(q.headers["sec-websocket-key"]+"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");sock.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "+a+"\r\n\r\n");setTimeout(()=>sock.destroy(),300)});
s.listen(8443,"127.0.0.1");
const o=https.createServer({key:fs.readFileSync("o.key"),cert:fs.readFileSync("o.crt")},(q,r)=>{r.writeHead(200);r.end("ok")});
o.on("upgrade",(q,sock)=>{const a=crypto.createHash("sha1").update(q.headers["sec-websocket-key"]+"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");sock.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "+a+"\r\n\r\n");setTimeout(()=>sock.destroy(),300)});
o.listen(8444,"127.0.0.1");' &
SRV=$!; sleep 1
cd /src/apps/desktop && npx esbuild smoke/corp-trust-electron.ts --bundle --platform=node --format=cjs --external:electron --outfile=$W/case.cjs --log-level=error
xvfb-run -a /src/node_modules/electron/dist/electron --no-sandbox $W/case.cjs 2>/dev/null | grep '^{'
kill $SRV
