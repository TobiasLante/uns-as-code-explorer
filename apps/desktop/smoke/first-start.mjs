// The first start in the real app, as a person who just installed it: a fresh profile, a button of the activation window, connected to the
// demo — on a computer where only the browser's verdict lets Node connect (a company's or a virus scanner's TLS inspection with a chain
// Node cannot follow). 0.3.12: "UNABLE_TO_GET_ISSUER_CERT_LOCALLY" with act-go, nothing at all with act-later.
//   node smoke/first-start.mjs <folder: el/ = a copy of electron's dist with explorer-defaults.json beside it, w-<name>/ = an app folder
//   whose main empties Node's CA list (tls.setDefaultCACertificates([]), then a no-op) and requires dist/main.cjs> <name> <port> [act-go|act-later]
import { createRequire } from 'node:module'; const { chromium } = createRequire(import.meta.url)('playwright-core');
import { spawn } from 'node:child_process'; import { mkdtempSync } from 'node:fs'; import { join } from 'node:path';
const [W,v,port,btn='act-go']=process.argv.slice(2), wait=(ms)=>new Promise(r=>setTimeout(r,ms)); const prof=mkdtempSync(join(W,'prof-'));
const app=spawn(W+'/el/electron',['--ozone-platform=headless','--no-sandbox','--remote-debugging-port='+port,'--user-data-dir='+prof,W+'/w-'+v],{stdio:'ignore'});
let v2; let b; for(let i=0;i<30&&!b;i++){try{b=await chromium.connectOverCDP('http://127.0.0.1:'+port)}catch{await wait(500)}}
let page; for(let i=0;i<20&&!page;i++){page=b.contexts()[0].pages().find(p=>p.url().startsWith('app://')); if(!page) await wait(300);}
for(let i=0;i<150;i++){ if(await page.evaluate(()=>document.getElementById('activate').open).catch(()=>false)) break; await wait(300);} await wait(500); await page.evaluate((x)=>{const f=()=>document.getElementById(x).click(); setTimeout(f,0);},btn); v2=v+' '+btn; const t=Date.now(); let last='';
while(Date.now()-t<22000){ await wait(700); const s=await page.evaluate(async()=>{const s=await window.explorer.status();return JSON.stringify({c:s.connected,topics:s.topics>0,msg:document.getElementById('connect-msg')?.textContent.replace(/· \d+ s.*/,'…').slice(0,170),act:document.getElementById('act-msg')?.textContent.slice(0,150)})}).catch(()=>last); if(s!==last){console.log(v2,((Date.now()-t)/1000).toFixed(1)+'s',s); last=s;} if(s.includes('"c":true')) break; }
app.kill(); process.exit(0);
