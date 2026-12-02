import {readFileSync, mkdirSync, writeFileSync, copyFileSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {join} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
export function previewHtml(){
 let html=readFileSync(join(root,'ember-local/page.template.html'),'utf8');
 const slots={
  '@@BRAND@@':'<div class="brand">GHOST <span>MARKETS / EMBER</span></div>',
  '@@LAUNCH_FORM@@':'<form id="launch-form" class="form-panel">',
  '@@TRADE_FORM@@':'<form id="trade-form" class="form-panel" hidden>',
  '@@LAUNCH_BUTTON@@':'<button class="btn" id="launch-button" type="button" disabled>Create fixed local market</button>',
  '@@TRADE_BUTTON@@':'<button class="btn" id="trade-button" type="button" disabled>Buy 0.1 synthetic SOL</button>'
 };
 for(const [key,value] of Object.entries(slots)) html=html.replace(key,value);
 html=html.replace(/<link[^>]*>/g,'').replace(/<script[^>]*><\/script>/g,'');
 html=html.replace('</head>','<link rel="stylesheet" href="preview.css"><link rel="stylesheet" href="local.css"><script defer src="preview.js"></script></head>');
 html=html.replace('Ember — GHOST local execution','GHOST Markets — Offline preview')
 .replace('LOCALNET · PRODUCTION BLOCKED','OFFLINE PREVIEW · NO TRANSACTIONS')
 .replace('The original Ember launch and trade forms use the verified local execution driver in this isolated build.','Read-only preview of the supplied Ember form template. Preview styling substitutes for the missing pinned upstream assets. No wallet, RPC, proofs or settlement are connected.')
 .replace('Disposable local wallet only.','Preview only.')
 .replace('The extension supplies transaction fee-payer signatures. Disposable shielded roles remain inside the SDK operator. This fixture does not establish personal wallet custody or permanent liquidity locking.','Wallet connection and signing are disabled. The reference amounts are synthetic; use the Launch and Trade tabs to inspect both forms.')
 .replace('Searching for localnet v1 wallets…','Wallet disabled in preview')
 .replace('<select id="wallet">','<select id="wallet" disabled>')
 .replace('id="ack"','id="ack" disabled')
 .replace('No wallet selected.','No wallet access in this preview.')
 .replace('Connecting to local controller…','OFFLINE PREVIEW — no execution')
 .replace('0 wallet responses · 0 / 12 finalized','0 wallet responses · 0 / 12 finalized (no runtime)')
 .replace('Isolated Ember local build.','Standalone form preview, not the pinned Ember build.');
 if(html.includes('@@'))throw Error('Unresolved template placeholder');
 return html;
}
export function buildPreview(dest=join(root,'dist')){
 mkdirSync(dest,{recursive:true});
 writeFileSync(join(dest,'index.html'),previewHtml());
 for(const name of ['preview.css','preview.js'])copyFileSync(join(root,'preview',name),join(dest,name));
 copyFileSync(join(root,'ember-local/local.css'),join(dest,'local.css'));
 return dest;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
 console.log('Offline preview built: '+buildPreview());
}
