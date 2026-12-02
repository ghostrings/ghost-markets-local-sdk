/** V4.8 private local reserve custody. Never import into a public HTTP handler.
 * This adapter borrows caller-held SDK objects; it does not accept a seed,
 * serialize private keys, select arbitrary recipients, sign or broadcast.
 * The composed holder's lifetime is scoped to the awaited callback.
 */
import {hex,same,ZERO_KEY_HEX} from '../../../shared/src/ghost-v4/abi.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 local custody: '+m);};

// Binding helper also exercised with test doubles. The private operator entry
// point imports the pinned SDK modules, rather than accepting a remote SDK.
export async function withLocalReserveHolder({core,ring,record,market,reserveAddress,reserveViewingKey,proofService,decodeAddress},use){
 need(record?.state==='pending'&&record.version===0n&&record.feeBps===300&&record.identity?.[0]?.every(x=>x===0xd6)&&record.identity?.[1]?.every(x=>x===0x4b),'fresh fixed local first-buy fixture required');
 need(typeof use==='function','scoped operator callback required');
 need(reserveAddress?.signingPublicKey?.signatureType()==='pda'&&same(decodeAddress(reserveAddress.solanaAddress()),market.reserve)&&same(record.roles[0].owner,market.reserve),'reserve identity differs');
 need(hex(reserveAddress.nullifierPublicKey)===ZERO_KEY_HEX&&same(reserveAddress.nullifierPublicKey,record.roles[0].nullifier),'reserve nullifier identity differs');
 need(same(reserveViewingKey?.publicKey?.()?.toBytes?.(),reserveAddress.viewingPublicKey?.toBytes?.()),'reserve viewing key identity differs');
 need(typeof core?.LocalKeys?.fromKeys==='function'&&typeof core?.NullifierKey?.fromSecret==='function'&&typeof ring?.LocalRingKeys?.fromKeys==='function'&&typeof ring?.ringWalletKeys==='function','missing pinned SDK custody contract');
 need(typeof proofService?.prove==='function'&&typeof proofService?.proveMerge==='function','explicit local proof capability required');
 let zero,base,extra;
 try {
  zero=core.NullifierKey.fromSecret(new Uint8Array(31));
  need(hex(zero.publicKey())===ZERO_KEY_HEX,'SDK zero key differs');
  const roles={address:reserveAddress,viewingKeys:[reserveViewingKey],nullifierKey:zero};
  base=core.LocalKeys.fromKeys(roles,proofService);
  extra=ring.LocalRingKeys.fromKeys({...roles,listRoot:reserveViewingKey});
  const holder=ring.ringWalletKeys(base,extra);
  need(same(holder.address().toBytes(),reserveAddress.toBytes()),'composed SDK holder differs');
  for(const name of ['address','viewingPublicKeys','decrypt','derive','transactionKeys','prove','proveMerge','listSalt','ringDeliverySecrets','viewTags'])need(typeof holder[name]==='function','missing holder method: '+name);
  return await use(holder);
 } finally {
  // These are SDK-owned copies. The original caller's viewing key remains held.
  try {extra?.destroy();} finally {try {base?.destroy();} finally {zero?.destroy();}}
 }
}
