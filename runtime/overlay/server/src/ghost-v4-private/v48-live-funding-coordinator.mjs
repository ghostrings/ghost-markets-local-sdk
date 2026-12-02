/** Live fixture wiring for the already tested funding state machine.
 * Only the trusted bootstrap's canonical loopback writer origin is variable. */
import {FIXED_SCOPE} from './v48-local-plan.mjs';
import {withFreshLocalV48Fixture} from './v48-fresh-fixture.mjs';
import {makeFundingClients} from './v48-sdk-funding.mjs';
import {runFundingSequence} from './v48-sdk-funding-coordinator.mjs';
import {openLocalEnrollmentWriter} from './v48-live-enrollment-writer.mjs';
import {makeLocalFundingOperator} from './v48-local-funding-operator.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 funding coordinator: '+m);};
/** Actual pinned SDK entry. The authorized writer service must already be
 * running, and the bootstrap adapter must bind the fresh mint and local
 * deployment to the same validator. This function never starts that service. */
export async function withSdkOwnedLocalFunding({scope,pins,mint,funder,source,vault,treeId,deployment,expected,journalDirectory,signFunder,fundFreshRoles,verifyCurrentMembership,writerOrigin},use){
 need(scope===FIXED_SCOPE&&deployment?.scope===FIXED_SCOPE&&process.env.ZOLANA_RING_SURFPOOL_FIXTURE==='1'&&process.env.ZOLANA_LOCALNET_URL==='http://127.0.0.1:23899','isolated synthetic validator required');
 const [{loadPinnedNativeSdk},ringApi,{PublicKey},{localRpc,validateDeployment,assertDeployment}]=await Promise.all([import('./sdk.mjs'),import('@heliuslabs/zolana-custom-rings'),import('@solana/web3.js'),import('./local-rpc.mjs')]);
 const sdk=await loadPinnedNativeSdk(),encodeAddress=b=>new PublicKey(b).toBase58(),decodeAddress=a=>new PublicKey(a).toBytes();
 return withFreshLocalV48Fixture({scope,pins,mint,feePayer:funder},async fixture=>{
  const ring=encodeAddress(fixture.market.ring),tree=encodeAddress(fixture.market.tree(treeId)),rpc=localRpc(),d=validateDeployment(deployment,{ring,encodeAddress,decodeAddress});
  for(const a of [mint,funder,source,vault,expected.registry,expected.writer,expected.servicePublicKey])need(encodeAddress(decodeAddress(a))===a,'noncanonical bootstrap address');
  const assertLive=()=>assertDeployment(rpc,d,{encodeAddress,commitment:'finalized'});await assertLive();
  const clients=await makeFundingClients({sdk,tree,treeId});
  const operator=await makeLocalFundingOperator({scope,fixture,deployment:d,source,vault,funder,journalDirectory,signFunder,fundFreshRoles,verifyCurrentMembership});
  const assertAuthorized=async()=>{await assertLive();const policy=await ringApi.fetchRingPolicy(clients.funding,ring);need(policy?.mode==='confidential'&&policy.hasPolicy===false&&policy.tracking===expected.registry&&policy.roles?.enrollmentWriter===expected.writer,'on-chain enrollment writer policy differs');};
  return runFundingSequence({fixture,sdk,ringApi,clients,expected,tree,treeId,mint,ring,source,vault,funder,decodeAddress,encodeAddress,assertLive,operator,writerFactory:prepared=>openLocalEnrollmentWriter({scope,prepared,expected,journalDirectory,assertAuthorized,origin:writerOrigin}) ,use});
 });
}
