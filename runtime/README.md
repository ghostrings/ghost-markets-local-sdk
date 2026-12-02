# Native runtime — integration source

**Fixed synthetic local development only. Production and mainnet blocked.**

This directory retains the original source overlay, reference Rust harnesses, pinned dependencies and guarded runtime runners. It does not include the full SDK, base application, prover artifacts, upstream repositories, cached toolchains or local evidence workspaces. The public npm commands do not execute this runtime.

The combined lifecycle is designed for three SDK enrollments, reservation/funding receipts, two actual application proofs, twelve distinct finalized coordinator transactions, exact extension responses, economic settlement and independent recovery. It retains the same disposable SDK-owned roles through funding and settlement. The original validator requires matching market, mint, ring, owners and commitments across reports. Rust supplies isolated validator setup and independent ledger verification. These are acceptance requirements, not results newly demonstrated by this public package.

The Ember local form wrapper requires the original eight pinned template/style/logo files. FIX1 uses the existing permitted `ghost-v48-browser.ember-` evidence directory namespace; runtime ownership and mode guards are unchanged.

## Prerequisites for a qualified local operator

- Exact retained V45 application and V46 baseline, matching the reference manifests.
- Pinned SDK distributions (`@heliuslabs/spr` 0.9.0-alpha and `@heliuslabs/zolana-custom-rings` 0.1.0-alpha), installed reviewed dependencies and original pinned application modules.
- Exact upstream first-buy and custom-ring workspaces, Xark, prover runtime, cached Rust toolchain 1.98.1, Go 1.27.4, Node 24+, and original native build tools.
- A dedicated Linux/WSL fixture with the original required local workspace layout, safe ownership/modes and no conflicting local ports.
- A disposable wallet explicitly supporting `solana:localnet` and version-1 transactions; never a personal or funded wallet.

Only after those prerequisites are independently established, the retained root `run-local-ember.sh` and `run-local-sdk-lifecycle.sh` are the original local candidate entry points. They intentionally refuse missing prerequisites; no public setup or deployment instructions are supplied. Do not weaken path, signature, proof, custody or recovery guards. The expected Ember marker is `GHOST_V48_EMBER_LOCAL_FORMS_RUNTIME_PASSED_LOCAL_ONLY`, which is not the same as the earlier reported lifecycle marker. Live Ember execution has not been independently established in this snapshot.

The recovery test simulates a lost acknowledgment after send returns, not a process killed mid-network-request. Never automatically replay uncertain sends. Permanent liquidity custody, production infrastructure, trusted setup provenance, independent audit and deployment authorization remain outstanding.
