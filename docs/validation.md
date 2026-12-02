# Verification scope

## Reproducible offline checks

The standard check uses Node.js 22+, Python 3.11+, Bash and Linux/WSL. It runs the supplied five top-level JavaScript suites, new preview tests, six original Python host suites and three original mock prover/adapter suites. It does not run the validator, create real proofs, sign live transactions or inspect an actual wallet.

The default suites exercise route parsing, wallet compatibility and fixed-message guards, synthetic controller acceptance and rejection, 12-step test-double receipts, startup namespace and permissions, same-custody evidence validation, mocked prover isolation, and the static preview. No missing upstream application imports are replaced with fake production modules.

Optional browser tests require Playwright and `/usr/bin/chromium`:

```sh
python3 -m pip install playwright==1.57.0
npm run test:browser
```

The above executes two original in-memory Chromium suites and the new desktop/mobile preview checks. To run the separately retained original browser-to-HTTP-controller suite in a normal environment that permits loopback navigation, use `npm run test:browser-http`. The packaging environment blocked Chromium's loopback navigation (`ERR_BLOCKED_BY_ADMINISTRATOR`), so that suite was not completed here. Python and Node loopback host tests did run. The screenshot generator is `npm run preview:screenshots`; generating new PNGs changes their hashes, so compare them with the committed captures rather than expecting the original release manifest to validate altered files.

## Supplied historical evidence (not newly executed)

The input package reports 196 tests for the prior SDK lifecycle (156 application host, 28 browser/wallet/route, 10 acceptance-scope and two controller protocol checks), 13 Ember candidate tests (four build, four route, two controller and three Chromium DOM), and 14 FIX1 tests (four startup, four build, four route and two controller). The FIX1 counts overlap earlier scopes; do not sum them as unique tests. The earlier combined SDK lifecycle pass was operator-reported, not independently reproduced here. The original historical logs and private handoff reports are not included in the public package. Their hashes remain in the original manifests.

## Not executed here

- Pinned Ember build, Ember controller and Ember DOM suites that require eight original upstream template/style/logo files.
- Application overlay suites requiring missing V45/V46 source modules and installed SDK dependencies.
- Live disposable wallet integration, Rust/SBF compilation, actual proofs, local validator funding and settlement, live Ember acceptance, production or mainnet.
- Independent security audit and verification of production trusted setup or permanent liquidity lock.

The release manifest validates current files, not authorship, correctness or audit status. GitHub Actions configuration is included; its remote run is not yet verified.
