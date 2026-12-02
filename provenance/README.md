# Source provenance

`input-archive.sha256` records the supplied source ZIP. `original-package.sha256` and `original-runtime.sha256` are the exact input manifests, verified before packaging. They refer to the original archive tree, not the current public tree. The release intentionally excludes private handoff reports and historical logs, and replaces root/runtime documentation. `SHA256SUMS` at the root and inside `runtime/` covers the current release. Native source, runner scripts, dependency pins, browser source and original runnable tests are preserved byte-for-byte.
