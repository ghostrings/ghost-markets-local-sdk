# Release gates

Public source inspection and isolated offline previews are distinct from execution authorization. The native runtime is not production-ready.

| Gate | Status |
| --- | --- |
| Original source and offline host checks | See `docs/validation.md` |
| SDK-owned same-custody local lifecycle | Prior operator-reported pass; not reproduced here |
| Ember pinned build and live wallet/ledger | Upstream inputs absent; live acceptance pending |
| Recovery | Simulated lost response only; actual in-flight interruption not established |
| Permanent liquidity custody | Not established; independently reviewed on-chain authority and withdrawal constraints required |
| Production infrastructure and keys | Not established |
| Independent security review and production trusted setup | Not performed/established |
| Production and mainnet | BLOCKED |

Never export wallet seed phrases, private note records or plaintext checkpoint keys. Preserve evidence privately and use only disposable local fixtures.
