# arra-hub: the hub door plugin, and the Studio Hub page as a prebuilt bundle (page/ -> hub.page.mjs + hub.page.css). `just` lists the recipes.
# ARRA_DIR: a checkout of arra-oracle-v3 with node_modules, for `build-page` (Tailwind) and the build tests (default: ../arra-oracle-v3).
# ARRA_CORE: arra's checkout for the tests that compare with core (default: ../arra-oracle-v3; it needs node_modules and src/arra/hub.ts).
plugins := env_var_or_default("ARRA_PLUGINS", env_var("HOME") + "/.arra/plugins")

default:
    @just --list

# parse every server file and the page sources, check plugin.json is valid JSON and that the page imports nothing of core's
check:
    bun build --no-bundle index.ts hub-*.ts --outdir /tmp/arra-hub-check >/dev/null
    bun build --no-bundle page/*.ts page/*.tsx --outdir /tmp/arra-hub-check-page >/dev/null
    ! rg -n "from ['\"](@/|@tools/|@ui-oracle/)" page || { echo "the page uses @arra/ui and host.api, never core's source"; exit 1; }
    bun -e 'JSON.parse(require("fs").readFileSync("plugin.json","utf8"))' && echo "ok: server and page files parse, plugin.json is JSON"

# unit tests always; the comparison with core (net, tokens, fts, reply, wire, fail-closed, serve) when ARRA_CORE is found (they say "skip" when it is not)
test:
    bun test --isolate tests/

# rebuild hub.page.mjs and hub.page.css from page/ (both are committed: an install runs no build)
build-page:
    bun scripts/build-page.ts

# record core's own door into tests/golden/door.json: only against a core that still has src/routes/hub
golden:
    RECORD_GOLDEN=1 bun test scripts/record-golden.test.ts

# copy this checkout into arra's plugin folder (a no-op when it already is that folder)
install:
    #!/usr/bin/env bash
    set -euo pipefail
    dest="{{plugins}}/hub"
    if [ "$(cd "$dest" 2>/dev/null && pwd -P)" = "$(pwd -P)" ]; then echo "already installed here: $dest"; exit 0; fi
    mkdir -p "$dest"
    rsync -a --exclude .git --exclude node_modules --exclude tests --exclude scripts --exclude page ./ "$dest/"
    echo "installed: $dest (arra picks it up without a restart)"

# bump the CalVer version (yy.m.d-alpha.HMM) in plugin.json and package.json; `just calver --check` only prints
calver *ARGS:
    bun scripts/calver.ts {{ARGS}}
