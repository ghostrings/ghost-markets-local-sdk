#!/usr/bin/env python3
"""Fail-closed local acceptance. This only inspects the reports emitted by
independently verified Rust + SDK execution; it cannot authorize a release."""
import json,re,sys
from pathlib import Path

def need(ok,msg):
 if not ok: raise ValueError(msg)

def exact(record,fields):
 need(type(record) is dict and all(type(record.get(k)) is type(v) and record[k]==v for k,v in fields.items()),'acceptance fields differ')

STEPS=[(op,step) for op,last in [('genesis','bind'),('buy','settle')] for step in ['open','append-0','append-640','append-1280','seal',last]]
B58=re.compile(r'[1-9A-HJ-NP-Za-km-z]{32,44}')
HEX=re.compile(r'[a-f0-9]{64}')
SIG=re.compile(r'[1-9A-HJ-NP-Za-km-z]{64,88}')

def validate_pair(f,r,payer):
 exact(f,{'state':'SDK_FUNDING_SEQUENCE_MATCHED_LOCAL_ONLY','scope':'LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY','sdkFunding':'EXERCISED_PINNED_TYPESCRIPT_SDK','privateRoleKeys':'NOT_EXPORTED','production':'BLOCKED','release':'BLOCKED','enrollments':3,'fundingTransactions':2,'receiptCount':3,'supply':'1000000000000000','quote':'100000000','mintAuthorityRevoked':True,'settlement':'EXERCISED_SAME_SDK_CUSTODY','originalEmberRoutes':'UNCHANGED','bootstrap':'RUST_LOCAL_SETUP_ONLY'})
 required={'result':'PASSED_LOCAL_V48_SDK_OWNED_LIFECYCLE','scope':'FIXED_SYNTHETIC_LOCAL_GENESIS_AND_FIRST_BUY','proofsGeneratedAndVerified':2,'finalizedCoordinatorTransactions':12,'version':'1','tokensRaw':'3223654693883','principalLamports':'97000000','feeLamports':'3000000','creatorDue':'900000','platformDue':'2100000','browserReview':'EXPLICIT_LOCAL_V1_WALLET_SIGNATURES','browserReviews':12,'browserWallet':'EXERCISED_LOCAL_V1_FEE_PAYER','browserWalletSignatures':12,'executionPayer':payer,'explicitCreateAndBuy':True,'typescriptNativePlanGeneration':'EXERCISED_PINNED_TYPESCRIPT_SDK','nativePlannerProof':'EXERCISED_PINNED_TYPESCRIPT_SDK','fundingEnrollment':'EXERCISED_PINNED_TYPESCRIPT_SDK','privateRoleKeys':'NOT_EXPORTED','liveRecoveryReads':12,'independentRecoveryReads':12,'interruptedSenderMatches':1,'interruptedBrowserRecovery':'GENESIS_SENDER_ACK_DISCARDED_SIGKILL_RECOVERED','uncertainSendRecovery':'DISCARDED_LOCAL_ACK_FINALIZED_EXACT_WIRE_NO_RESUBMIT','permanentLiquidityLock':'NOT_ESTABLISHED','legacyEmberButtons':'UNCHANGED','production':'BLOCKED','release':'BLOCKED'}
 exact(r,required)
 for k in ('market','mint','ring','tree','funder','source','vault','registry','writer','servicePublicKey'):
  need(isinstance(f.get(k),str) and B58.fullmatch(f[k]),'invalid funding identity: '+k)
 need(isinstance(payer,str) and B58.fullmatch(payer),'invalid local payer')
 owners=f.get('owners');anchors=f.get('anchors')
 need(type(owners) is list and len(owners)==3 and all(isinstance(a,str) and B58.fullmatch(a) for a in owners) and len(set([payer,f['funder'],f['writer'],*owners]))==6,'distinct SDK owners and payer required')
 need(type(anchors) is list and len(anchors)==2 and len(set(anchors))==2 and all(isinstance(a,str) and HEX.fullmatch(a) for a in anchors),'invalid funding commitments')
 for a,b in [('fundingMarket','market'),('fundingMint','mint'),('fundingRing','ring'),('fundingOwners','owners'),('fundingAnchors','anchors')]:
  need(r.get(a)==f[b],'funding and settlement identity differ: '+a)
 slot=f.get('membershipSlot');need(type(slot) is int and slot>=0 and type(f.get('treeId')) is int and 0<=f['treeId']<=65535,'invalid membership slot or tree')
 need(isinstance(r.get('head'),str) and HEX.fullmatch(r['head']),'invalid settled head')
 receipts=r.get('receipts');need(type(receipts) is list and len(receipts)==12 and [(x.get('operation'),x.get('step')) for x in receipts]==STEPS,'incomplete coordinator sequence')
 need(all(isinstance(x.get('signature'),str) and SIG.fullmatch(x['signature']) and type(x.get('slot')) is int and x['slot']>=slot for x in receipts),'invalid finalized receipt')
 need(len({x['signature'] for x in receipts})==12 and all(a['slot']<=b['slot'] for a,b in zip(receipts,receipts[1:])),'duplicate or out-of-order receipts')
 return {**required,'sdkEnrollments':3,'sdkFundingTransactions':2,'fundingMarket':f['market'],'fundingMint':f['mint'],'sameSdkCustody':True}

def read(p):return json.loads(p.read_text())

def validate_evidence(root,payer):
 e=Path(root)/'evidence';f=read(e/'v48-sdk-owned-funding.json');r=read(e/'v47-runtime.json');summary=validate_pair(f,r,payer);log=(e/'application-runtime.log').read_text();j=e/'sdk-funding-journal'
 seq=read(j/'sdk-enrollment-sequence.json')
 for k in ('ring','registry','writer','servicePublicKey'):need(seq.get(k)==f[k],'enrollment journal identity differs')
 req=seq.get('requests');need(type(req) is list and len(req)==3 and {x['owner'] for x in req}==set(f['owners']),'incomplete enrollment journal')
 for x in req:
  h=x['sha256'];need(isinstance(h,str) and HEX.fullmatch(h),'invalid enrollment digest');p=read(j/('enrollment-'+h+'.pending.json'));a=read(j/('enrollment-'+h+'.ack.json'));need(p['owner']==a['owner']==x['owner'] and p['requestSha256']==a['requestSha256']==h and a['state']=='WRITER_ACK_ONLY_NOT_FINALIZED','enrollment acknowledgement differs')
 receipts=[]
 for stage in ['reservation','base-submit','quote-submit']:
  intent=read(j/(stage+'.pending.json'));record=read(j/(stage+'.receipt.json'));receipt=record['result'];need(record['intent']==intent and receipt['signature']==intent['signature'] and receipt['stage']==intent['stage']==stage and receipt['state']=='FINALIZED_LOCAL_MATCHED' and type(receipt['slot']) is int,'funding receipt differs');receipts.append(receipt)
 need(len({x['signature'] for x in receipts})==3 and receipts[0]['slot']<=receipts[1]['slot']<=receipts[2]['slot']<=f['membershipSlot'],'funding finality order differs')
 need(not {x['signature'] for x in receipts}.intersection(x['signature'] for x in r['receipts']),'funding and coordinator signatures overlap')
 markers=['GHOST_V48_SDK_AUTHORIZED_WRITER_STARTED_LOCAL_ONLY','GHOST_V48_SDK_FUNDING_LEDGER_MATCHED enrollments=3 funding_transactions=2 supply_raw=1000000000000000 quote_lamports=100000000 memberships=2','GHOST_V48_SAME_SDK_CUSTODY_BOUND PASS','GHOST_V48_SAME_SDK_CUSTODY_OUTPUTS_VERIFIED memberships=3','GHOST_V47_APPLICATION_RUNTIME_SETTLED version=1 tokens_raw=3223654693883 principal_lamports=97000000 fee_lamports=3000000 finalized_steps=12','GHOST_V48_ACTUAL_TYPESCRIPT_PLAN PASS','GHOST_V48_ACTUAL_TYPESCRIPT_NATIVE_PROOF PASS','GHOST_V48_TYPESCRIPT_LEDGER_RECONCILIATION PASS','GHOST_V48_RESTART_SESSION_SAVED_LOCAL_ONLY','GHOST_V48_FIXED_BUY_INTENT_ACCEPTED','GHOST_V48_GENESIS_SENDER_TERMINATED_AFTER_SEND','GHOST_V48_INTERRUPTED_SENDER_RECOVERED PASS','GHOST_V48_LOST_ACK_OUTCOME_UNKNOWN PASS','GHOST_V48_LOST_ACK_FINALIZED_MATCH PASS','1 test run: 1 passed']
 need(all(x in log for x in markers),'missing independent runtime acceptance marker')
 need(log.count('GHOST_V48_LIVE_JOURNAL_REOPEN_MATCHED count=')==12 and log.count('GHOST_V48_INDEPENDENT_RECOVERY_WORKER_MATCHED count=')==12,'incomplete recovery reads')
 return summary

if __name__=='__main__':
 need(len(sys.argv)==3,'expected runtime root and disposable fee payer');print(json.dumps(validate_evidence(Path(sys.argv[1]),sys.argv[2]),sort_keys=True))
