/** No generic wallet methods, key derivation, or RPC. One local fixture payer. */
const need=(v,m)=>{if(!v)throw Error('GHOST V48 wallet: '+m);};
const addr=s=>typeof s==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const coordinator='64vAjavmMNGzTnm4iQTupetDJun6WmVVubzDNWMw2zC2';
const chain='solana:localnet';
const tags={open:'GHLPRFO4','append-0':'GHLPRFA4','append-640':'GHLPRFA4','append-1280':'GHLPRFA4',seal:'GHLPRFS4',bind:'GHLINIT4',settle:'GHPUBL4!'};
const steps=['genesis','buy'].flatMap(operation=>['open','append-0','append-640','append-1280','seal',operation==='genesis'?'bind':'settle'].map(step=>({operation,step})));
export function isLocalV1Wallet(wallet){const f=wallet?.features?.['solana:signTransaction'];return wallet?.chains?.includes(chain)&&typeof wallet?.features?.['standard:connect']?.connect==='function'&&f?.supportedTransactionVersions?.includes(1)&&typeof f.signTransaction==='function';}
export function localAccounts(wallet){if(!isLocalV1Wallet(wallet))return [];return Array.from(wallet.accounts??[]).filter(a=>addr(a.address)&&a.publicKey instanceof Uint8Array&&a.publicKey.length===32&&a.chains?.includes(chain)&&a.features?.includes('solana:signTransaction'));}
export async function connectLocalV1Wallet(wallet){need(isLocalV1Wallet(wallet),'localnet version 1 support required');await wallet.features['standard:connect'].connect();const accounts=localAccounts(wallet);need(accounts.length>0,'no compatible localnet account');return accounts;}
export function encodeWire(wire){need(wire instanceof Uint8Array&&wire.length>0&&wire.length<=4096,'invalid wallet packet');return btoa(String.fromCharCode(...wire));}
export function decodeWire(s){need(typeof s==='string'&&s.length>0&&s.length<=5464,'invalid wire');const v=Uint8Array.from(atob(s),x=>x.charCodeAt(0));need(encodeWire(v)===s,'invalid wire encoding');return v;}
export function validateWalletReview(p,account,index){
 need(Number.isInteger(index)&&index>=0&&index<12&&p?.schema==='GHOST_V48_EXTENSION_REVIEW_1'&&p.id===String(index+1).padStart(2,'0'),'stale review');const step=steps[index];
 need(p.operation===step.operation&&p.step===step.step&&p.tag===tags[step.step]&&addr(p.market)&&digest(p.messageSha256)&&digest(p.checkpointId),'unexpected local operation');
 need(p.feePayer===account.address&&Array.isArray(p.signers)&&p.signers[0]===account.address&&p.signers.length===(p.operation==='genesis'&&p.step==='bind'?3:2)&&p.signers.every(addr)&&new Set(p.signers).size===p.signers.length,'unexpected signer set');
 return Object.freeze({scope:'LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY',production:'BLOCKED',market:p.market,checkpointId:p.checkpointId,operation:p.operation,step:p.step,messageSha256:p.messageSha256,signer:account.address,wire:decodeWire(p.wire)});
}
export async function signFixedWalletReview({wallet,account,pending,index,approvePrivateV4Step}){
 need(isLocalV1Wallet(wallet)&&localAccounts(wallet).includes(account),'local wallet account changed or unsupported');const review=validateWalletReview(pending,account,index);
 const returned=await approvePrivateV4Step({wallet,account,review,confirm:async(r,decoded)=>r.messageSha256===pending.messageSha256&&decoded.version===1&&decoded.feePayer===account.address&&decoded.instructions.length===1&&decoded.instructions[0]?.programAddress===coordinator&&new TextDecoder().decode(decoded.instructions[0].data?.subarray(0,8))===pending.tag});
 need(localAccounts(wallet).includes(account),'wallet changed during signing');return encodeWire(returned);
}
