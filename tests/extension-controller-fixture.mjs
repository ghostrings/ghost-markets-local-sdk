// TEST DOUBLE ONLY. No actual signatures, ledger, or proof generation.
import {createBrowserWalletGate} from '../runtime/overlay/ops/ghost-v47/browser-wallet-gate-v48.mjs';
import {awaitFixedBuyIntent} from '../runtime/overlay/ops/ghost-v47/browser-buy-intent-v48.mjs';
import {STEPS} from '../runtime/overlay/ops/ghost-v47/browser-review-v48.mjs';
const [dir,payer]=process.argv.slice(2),creator='B'.repeat(44),platform='C'.repeat(44),market='D'.repeat(44);
const gate=await createBrowserWalletGate(dir,payer,{timeoutMs:10000,pollMs:25});
for(let i=0;i<12;i++){
 if(i===6)await awaitFixedBuyIntent(dir,payer,market,{timeoutMs:10000,pollMs:25});
 const s=STEPS[i],tag=['GHLPRFO4','GHLPRFA4','GHLPRFA4','GHLPRFA4','GHLPRFS4',i<6?'GHLINIT4':'GHPUBL4!'][i%6];
 const r={...s,scope:'LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY',production:'BLOCKED',market,feePayer:payer,signers:i===5?[payer,creator,platform]:[payer,creator],signer:payer,messageSha256:(i+1).toString(16).padStart(64,'0'),checkpointId:'e'.repeat(64)};
 await gate.sign(r,tag,Uint8Array.of(1,2,3));gate.requireReviewedCosigner({...r,signer:creator},tag);if(i===5)gate.requireReviewedCosigner({...r,signer:platform},tag);
 console.log(`GHOST_V47_FINALIZED operation=${s.operation} step=${s.step} signature=${'ABCDEFGHJKLM'[i].repeat(88)}`);
}
gate.assertComplete();
