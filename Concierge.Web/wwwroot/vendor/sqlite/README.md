# SQLite browser assets

Five files from the official SQLite 3.54.1 WebAssembly distribution at
https://www.sqlite.org/2026/sqlite-wasm-3540100.zip. SQLite is dedicated to
the public domain. The downloaded archive's SHA3-256 matched the value on
https://www.sqlite.org/download.html:

`87e24f6a4588692310b7942dc2fa7c7275bb9ba2e01d553e4115aa4a904a0050`

The browser storage test opens `opfs`, confirms persistence across a page reload,
and confirms a second browser profile sees no first-profile rows. These files
provide the storage engine only; Concierge's Web pages have not yet been moved
from Interactive Server to the browser.
