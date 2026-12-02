# Local packaging validation

Environment: Linux, Node.js 22.16.0, npm 10.9.2, Python 3.13.5, Chromium with Playwright 1.57.0.

| Check | Result |
| --- | --- |
| Original package manifest | 180/180 entries verified |
| Original nested runtime manifest | 88/88 entries verified |
| Original package entries retained unchanged | 133 |
| Dependency-free npm install | Passed (`npm ci --offline --ignore-scripts --no-audit --no-fund`) |
| Node host tests | 36/36 (32 original, 4 new preview) |
| Python host tests | 50/50 (24 original scope/controller/startup checks, 26 mock worker/adapter tests) |
| JS/Python/shell syntax checks | 120 passed |
| Static preview build and loopback HTTP GET | Passed |
| Optional in-memory Chromium tests | 6/6 (4 original, 2 preview desktop/mobile) |
| Original browser-to-HTTP-controller suite | Not completed: sandbox navigation policy blocked loopback |
| Native SDK, original pinned Ember build, live proof/settlement | Not run: required upstream workspace/artifacts absent |

The 86 default automated cases and six optional browser cases are current offline results, not native runtime acceptance. Original historical test counts are documented separately. No independent audit or production authorization is asserted.
