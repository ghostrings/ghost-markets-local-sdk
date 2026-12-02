# GHOST Markets — Local SDK & Ember

**V4.8 · Ember FIX1 · Local research snapshot**

GHOST Markets is a Solana Privacy Rings research project. This snapshot contains the local browser interfaces, SDK-owned custody and funding integration, proof/settlement runner overlays, and the isolated Ember launch/trade form candidate. It is designed to exercise one fixed synthetic market and first buy, not arbitrary token listings or public trading.

**Production, public service execution, real asset custody and mainnet remain blocked.** The offline preview and host tests are independently runnable. The complete native runtime is not bundled.

## Quick start

Requirements: Node.js 22+ (24 recommended), npm, Python 3.11+ and Bash on Linux or WSL. The preview itself only requires Node.js. No npm dependencies, wallet, RPC endpoint, validator, credentials or prover are needed for the offline commands.

```sh
git clone https://github.com/ghostrings/ghost-markets-local-sdk.git
cd ghost-markets-local-sdk
npm ci --offline
npm start
```

Open **http://127.0.0.1:4173/**. Use Launch and Trade to inspect the two read-only forms. Stop with Ctrl+C. The preview uses the included Ember page template with independent preview styling because the eight pinned upstream template/style/logo files are not included. It has no wallet connection, signing, proof generation, settlement, or transaction routes. It cannot certify the native integration.

```sh
npm test            # Node and Python self-contained host tests
npm run verify      # public release + runtime SHA-256 manifests
npm run build       # four static preview assets in dist/
npm run check       # verify, syntax, host tests, preview build
```

## Preview

| Launch | Trade |
| --- | --- |
| ![Offline launch form](docs/previews/launch-desktop.png) | ![Offline trade form](docs/previews/trade-desktop.png) |

[Mobile preview](docs/previews/trade-mobile.png) · [Verification scope](docs/validation.md) · [Native integration requirements](runtime/README.md)

Screenshots are actual Chromium renders of the offline preview, not live transactions or the original pinned Ember build.

## Fixed synthetic reference

| Item | Reference |
| --- | ---: |
| Token supply | 1,000,000,000 |
| Decimals | 6 |
| First buy | 0.1 SOL |
| Trading fee | 3% |
| Principal | 0.097 SOL |
| Total fee | 0.003 SOL |
| Creator fee | 0.0009 SOL |
| Platform fee | 0.0021 SOL |
| Expected output | 3,223,654.693883 tokens |
| Raw token units | 3,223,654,693,883 |

The values are fixed synthetic references, not a live quote, guarantee of liquidity, or financial offer.

## Source architecture

The retained local runtime is designed to use SDK-generated disposable shielded roles through enrollment, atomic funding, proof preparation and settlement. The extension supplies only the coordinator fee-payer signature. The fixed flow is six genesis reviews followed by six buy reviews. The Ember controller additionally binds the 14 route events (launch, six genesis decisions, buy, six buy decisions) to the underlying lifecycle evidence. The startup path FIX1 preserves the existing runtime gate namespace and permission checks.

The loss-of-acknowledgment case discards a response after the RPC call returns, then reconciles the finalized wire. It does not establish recovery from an actual in-flight network interruption. No retry of unknown outcomes. The intended permanent liquidity lock remains unestablished.

| Path | Contents |
| --- | --- |
| `ember-local/` | Pinned-template builder, original local form template, browser entry, routes, controller and local CSS |
| `sdk-browser/` | SDK-owned lifecycle browser source |
| `wallet-browser/`, `browser/` | Prior local browser interfaces |
| `runtime/overlay/` | Original runtime integration, host tests and wallet/prover adapters |
| `runtime/reference/` | Rust harness references, patches and dependency pins |
| `runtime/*.sh`, `run-local-*.sh` | Original guarded integration runners |
| `preview/`, `scripts/` | Independent read-only preview and public verification tools |
| `tests/`, `runtime/tests/` | Original host and browser tests and new preview tests |
| `provenance/` | Input archive digest, original manifests and preservation record |
| `docs/`, `evidence/` | Preview captures, scope and validation record |
| `.github/workflows/` | Offline CI workflow |

## Native integration

The original local runtime is retained, including all production blocks and dependency checks. It is not a self-contained native SDK distribution. The pinned V45 application, exact SDK packages, upstream workspaces, prover/validator tooling and disposable localnet/version-1 wallet are missing from this ZIP. Do not remove the guards or substitute a personal wallet. See [runtime requirements](runtime/README.md) and [release gates](RELEASE-GATES.md).

## Distribution and security

This is a research source snapshot, not an audited or deployable financial product. No license has been assigned by this package; confirm distribution rights for the included source and upstream dependencies before publishing. See [SECURITY.md](SECURITY.md) and [source notice](LICENSE-NOTICE.md).
