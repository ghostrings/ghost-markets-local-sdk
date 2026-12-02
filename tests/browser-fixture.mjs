// TEST DOUBLE ONLY. No proof, SDK, signing, RPC, or ledger activity.
import {createBrowserReviewGate,STEPS} from '../runtime/overlay/ops/ghost-v47/browser-review-v48.mjs';
const gate=await createBrowserReviewGate(process.argv[2],{timeoutMs:10_000,pollMs:25});
const a=['A','B','C','D'].map(x=>x.repeat(44));
for(let i=0;i<STEPS.length;i++){
 const s=STEPS[i],tag=['GHLPRFO4','GHLPRFA4','GHLPRFA4','GHLPRFA4','GHLPRFS4',i<6?'GHLINIT4':'GHPUBL4!'][i%6];
 const r={...s,scope:'LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY',production:'BLOCKED',market:a[0],feePayer:a[1],signers:i===5?[a[1],a[2],a[3]]:[a[1],a[2]],signer:a[1],messageSha256:(i+1).toString(16).padStart(64,'0')};
 await gate.review(r,tag);await gate.review({...r,signer:a[2]},tag);
 // This is a fake receipt marker to exercise the controller parser in tests.
 console.log(`GHOST_V47_FINALIZED operation=${s.operation} step=${s.step} signature=${'ABCDEFGHJKLM'[i].repeat(88)}`);
}
gate.assertComplete();
