"""Report validation unit tests. No real ledger or SDK execution."""
import copy,runpy
from pathlib import Path
kit=Path(__file__).resolve().parents[1]
v=runpy.run_path(str(kit/'runtime/validate-sdk-owned-lifecycle.py'))
# Use the exact new acceptance schema in a synthetic record.
payer='A'*44
f={'state':'SDK_FUNDING_SEQUENCE_MATCHED_LOCAL_ONLY','scope':'LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY','sdkFunding':'EXERCISED_PINNED_TYPESCRIPT_SDK','privateRoleKeys':'NOT_EXPORTED','production':'BLOCKED','release':'BLOCKED','enrollments':3,'fundingTransactions':2,'receiptCount':3,'supply':'1000000000000000','quote':'100000000','mintAuthorityRevoked':True,'settlement':'EXERCISED_SAME_SDK_CUSTODY','originalEmberRoutes':'UNCHANGED','bootstrap':'RUST_LOCAL_SETUP_ONLY','membershipSlot':50,'treeId':0,'owners':['B'*44,'C'*44,'D'*44],'anchors':['a'*64,'b'*64]}
for i,k in enumerate(('market','mint','ring','tree','funder','source','vault','registry','writer','servicePublicKey')):f[k]='EFGHJKLMNP'[i]*44
r={'result':'PASSED_LOCAL_V48_SDK_OWNED_LIFECYCLE','scope':'FIXED_SYNTHETIC_LOCAL_GENESIS_AND_FIRST_BUY','proofsGeneratedAndVerified':2,'finalizedCoordinatorTransactions':12,'version':'1','tokensRaw':'3223654693883','principalLamports':'97000000','feeLamports':'3000000','creatorDue':'900000','platformDue':'2100000','browserReview':'EXPLICIT_LOCAL_V1_WALLET_SIGNATURES','browserReviews':12,'browserWallet':'EXERCISED_LOCAL_V1_FEE_PAYER','browserWalletSignatures':12,'executionPayer':payer,'explicitCreateAndBuy':True,'typescriptNativePlanGeneration':'EXERCISED_PINNED_TYPESCRIPT_SDK','nativePlannerProof':'EXERCISED_PINNED_TYPESCRIPT_SDK','fundingEnrollment':'EXERCISED_PINNED_TYPESCRIPT_SDK','privateRoleKeys':'NOT_EXPORTED','liveRecoveryReads':12,'independentRecoveryReads':12,'interruptedSenderMatches':1,'interruptedBrowserRecovery':'GENESIS_SENDER_ACK_DISCARDED_SIGKILL_RECOVERED','uncertainSendRecovery':'DISCARDED_LOCAL_ACK_FINALIZED_EXACT_WIRE_NO_RESUBMIT','permanentLiquidityLock':'NOT_ESTABLISHED','legacyEmberButtons':'UNCHANGED','production':'BLOCKED','release':'BLOCKED','fundingMarket':f['market'],'fundingMint':f['mint'],'fundingRing':f['ring'],'fundingOwners':f['owners'],'fundingAnchors':f['anchors'],'head':'e'*64,'receipts':[{'operation':op,'step':step,'signature':'123456789ABC'[i]*88,'slot':51+i} for i,(op,step) in enumerate(v['STEPS'])]}
assert v['validate_pair'](f,r,payer)['sameSdkCustody'] is True
print('PASS valid same-custody report pair')
checks=[('old funding-only gate',lambda a,b:a.update(settlement='NOT_EXERCISED_THIS_FUNDING_GATE')),('old Rust-funded runtime',lambda a,b:b.update(fundingEnrollment='RUST_BOOTSTRAP_FRESH_SYNTHETIC_ROLES')),('different market',lambda a,b:b.update(fundingMarket='Z'*44)),('different note anchors',lambda a,b:b.update(fundingAnchors=['c'*64,'d'*64])),('wrong owners',lambda a,b:b.update(fundingOwners=['Q'*44,'R'*44,'S'*44])),('early receipt',lambda a,b:b['receipts'][0].update(slot=49)),('duplicate signature',lambda a,b:b['receipts'][1].update(signature=b['receipts'][0]['signature'])),('incomplete recovery',lambda a,b:b.update(independentRecoveryReads=11)),('unauthorized release',lambda a,b:b.update(production='AUTHORIZED'))]
for name,modify in checks:
 a,b=copy.deepcopy(f),copy.deepcopy(r);modify(a,b)
 try:v['validate_pair'](a,b,payer)
 except ValueError:print('PASS refused '+name)
 else:raise AssertionError('accepted '+name)
print('GHOST_V48_SDK_LIFECYCLE_ACCEPTANCE_SCOPE_TESTS 10/10 PASS')
