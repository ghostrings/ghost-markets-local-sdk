"""Synthetic report validation only; no ledger or signer."""
import importlib.util
from pathlib import Path
spec=importlib.util.spec_from_file_location('c',Path(__file__).resolve().parents[1]/'browser/controller.py')
c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
r={'result':'PASSED_LOCAL_V48_TS_RESTART_RUNTIME','scope':'FIXED_SYNTHETIC_LOCAL_GENESIS_AND_FIRST_BUY','proofsGeneratedAndVerified':2,'finalizedCoordinatorTransactions':12,'version':'1','tokensRaw':'3223654693883','principalLamports':'97000000','feeLamports':'3000000','creatorDue':'900000','platformDue':'2100000','browserReview':'EXPLICIT_LOCAL_SYNTHETIC_STEP_APPROVALS','browserReviews':12,'browserWallet':'NOT_EXERCISED_EPHEMERAL_FIXTURE_SIGNERS','typescriptNativePlanGeneration':'EXERCISED_PINNED_TYPESCRIPT_SDK','nativePlannerProof':'EXERCISED_PINNED_TYPESCRIPT_SDK','fundingEnrollment':'RUST_BOOTSTRAP_FRESH_SYNTHETIC_ROLES','liveRecoveryReads':12,'independentRecoveryReads':12,'permanentLiquidityLock':'NOT_ESTABLISHED','production':'BLOCKED','release':'BLOCKED','receipts':[{'operation':op,'step':step,'signature':'synthetic-report-'+str(i),'slot':i} for i,(op,step) in enumerate(c.STEPS)]}
assert c.expected_result(r)['liveRecoveryReads']==12
for change in [{'typescriptNativePlanGeneration':'NOT_EXERCISED_RUST_SDK_PLAN_USED'},{'liveRecoveryReads':11},{'independentRecoveryReads':11},{'production':'AUTHORIZED'}]:
 try:c.expected_result({**r,**change})
 except Exception:pass
 else:raise AssertionError('unsafe scope accepted')
 print('PASS reject '+next(iter(change)))
print('GHOST_V48_ACCEPTANCE_SCOPE_TEST_DOUBLES 4/4 PASS')
