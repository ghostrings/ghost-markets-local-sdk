/** Fresh SDK-owned identities for the fixed local fixture. No personal wallet
 * import, key serialization, mainnet, HTTP handler or transaction submission.
 * The local operator must retain this callback until funding and planning end. */
import {hex,same,ZERO_KEY_HEX} from '../../../shared/src/ghost-v4/abi.mjs';
import {marketAddresses,reservation,requireMarket} from '../../../shared/src/ghost-v4/instructions.mjs';
import {normalizeSelected} from '../../../shared/src/ghost-v4/proof-request.mjs';
import {FIXED_SCOPE} from './v48-local-plan.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 fixture: '+m);};
export const FIXTURE_BASE=1_000_000_000_000_000n;
export const FIXTURE_QUOTE=100_000_000n;
const SOL='11111111111111111111111111111111';
// A real SDK keypair produces its own note identity. Never synthesize a
// viewing key from a public market record or borrow a settled fixture key.
export async function withGeneratedFixtureRoles({keys,pins,market,feePayer,encodeAddress,decodeAddress},use){
 need(pins.domain?.length===32&&pins.domain.every(x=>x===0xd6)&&market.app?.length===32&&market.app.every(x=>x===0x4b),'local fixture coordinator required');
 need(typeof use==='function'&&encodeAddress(decodeAddress(feePayer))===feePayer,'private operator and canonical payer required');
 const owned=[];let open=true,failed=false;
 const own=x=>{owned.push(x);return x;};
 const alive=()=>need(open,'fixture custody is closed');
 try{
  const creator=own(keys.ShieldedKeypair.generate('ed25519')),platform=own(keys.ShieldedKeypair.generate('ed25519')),trader=own(keys.ShieldedKeypair.generate('ed25519'));
  const reserveViewingKey=own(keys.ViewingKey.generate()),zero=own(keys.NullifierKey.fromSecret(new Uint8Array(31)));
  need(hex(zero.publicKey())===ZERO_KEY_HEX,'SDK zero key differs');
  const reserveAddress=keys.ShieldedAddress.forPda({pda:market.reserve,nullifierPublicKey:zero.publicKey(),viewingPublicKey:reserveViewingKey.publicKey()});
  const creatorAddress=creator.shieldedAddress(),platformAddress=platform.shieldedAddress(),traderAddress=trader.shieldedAddress();
  need(reserveAddress.signingPublicKey.signatureType()==='pda'&&same(decodeAddress(reserveAddress.solanaAddress()),market.reserve)&&same(reserveAddress.nullifierPublicKey,zero.publicKey()),'reserve identity differs');
  const addresses=[reserveAddress,creatorAddress,platformAddress,traderAddress];
  need(addresses.slice(1).every(a=>a.signingPublicKey.signatureType()==='ed25519')&&new Set([feePayer,...addresses.map(a=>a.solanaAddress())]).size===5,'distinct fixture roles required');
  const r=reservation(pins,market,{payer:decodeAddress(feePayer),creator:decodeAddress(creatorAddress.solanaAddress()),platform:decodeAddress(platformAddress.solanaAddress()),creatorNullifier:creatorAddress.nullifierPublicKey,platformNullifier:platformAddress.nullifierPublicKey,feeBps:300});
  const publicRoles=Object.freeze(Object.fromEntries(['reserve','creator','platform','trader'].map((name,i)=>[name,Object.freeze({address:addresses[i].solanaAddress(),shieldedAddressHex:hex(addresses[i].toBytes())})])));
  const traderNullifierKey=own(trader.nullifierKey());
  need(same(traderNullifierKey.publicKey(),traderAddress.nullifierPublicKey),'trader note identity differs');
  // The trusted bootstrap may enroll/fund these fresh SDK identities. This
  // closure never treats a prepared output as a finalized spendable note.
  const context=Object.freeze({scope:FIXED_SCOPE,market,feePayer,publicRoles,reserveAddress,reserveViewingKey,creatorAddress,platformAddress,traderAddress,traderNullifierKey,
   reservation(){alive();return reservation(pins,market,{payer:decodeAddress(feePayer),creator:decodeAddress(creatorAddress.solanaAddress()),platform:decodeAddress(platformAddress.solanaAddress()),creatorNullifier:creatorAddress.nullifierPublicKey,platformNullifier:platformAddress.nullifierPublicKey,feeBps:300});},
   assertReserved(raw){alive();requireMarket(pins,market,raw);need(same(raw,r.record),'reserved account does not bind freshly generated roles');},
   // These remain disposable in-process SDK objects for enrollment. They are
   // not browser extension identities and must never be serialized.
   enrollmentRoles(){alive();return Object.freeze({creator,platform,trader});}
  });
  return await use(context);
 }catch(e){failed=true;throw e;}finally{
  open=false;let cleanupFailed=false;
  for(const value of owned.reverse()){try{value.destroy();}catch{cleanupFailed=true;}}
  if(cleanupFailed&&!failed)throw Error('GHOST V48 fixture: SDK key cleanup failed');
 }
}
export async function withFreshLocalV48Fixture({scope,pins,mint,feePayer},use){
 need(scope===FIXED_SCOPE,'local synthetic fixture scope required');
 const [{loadPinnedNativeSdk},{PublicKey},keys]=await Promise.all([import('./sdk.mjs'),import('@solana/web3.js'),import('@heliuslabs/spr/keypair')]);
 await loadPinnedNativeSdk();
 const encodeAddress=b=>new PublicKey(b).toBase58(),decodeAddress=a=>new PublicKey(a).toBytes();
 need(encodeAddress(decodeAddress(mint))===mint&&mint!==SOL,'fresh synthetic SPL mint required');
 const market=marketAddresses(pins,decodeAddress(mint),(program,seeds)=>PublicKey.findProgramAddressSync(seeds.map(s=>Buffer.from(s)),new PublicKey(program))[0].toBytes());
 return withGeneratedFixtureRoles({keys,pins,market,feePayer,encodeAddress,decodeAddress},use);
}
// Bind a deposit output to the actual SDK identity, ring, amount, tree and
// independently observed commitment. This is a note-shape check, not a
// substitute for finality, inclusion, or nullifier non-inclusion verification.
export function bindFixtureDepositInput({sdk,utxo,key,address,ring,treeId,asset,amount,observedAnchor,decodeAddress}){
 need(utxo instanceof sdk.Utxo&&key instanceof sdk.NullifierKey,'actual SDK deposit and key required');
 need([FIXTURE_BASE,FIXTURE_QUOTE].includes(amount)&&((asset===SOL)===(amount===FIXTURE_QUOTE)),'fixed fixture deposit amount required');
 need(same(key.publicKey(),address.nullifierPublicKey)&&same(utxo.owner.toBytes(),address.signingPublicKey.toBytes())&&utxo.asset===asset&&utxo.amount===amount,'deposit identity or amount differs');
 need(Number.isInteger(treeId)&&treeId>=0&&treeId<=65535,'invalid fixture tree');
 const input=sdk.ProofInputUtxo.fromNullifierKey(utxo,key,{},treeId);
 const opening=normalizeSelected(input,{ring,decodeAddress});
 need(opening.note.anchor===hex(observedAnchor)&&opening.note.owner===hex(decodeAddress(address.solanaAddress()))&&opening.note.amount===amount.toString(),'observed deposit commitment differs');
 return input;
}
