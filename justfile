# arra-hub: the hub door plugin (server side only). `just` lists the recipes.
# ARRA_CORE: arra's checkout for the tests that compare with core (default: ../arra-oracle-v3; it needs node_modules and src/arra/hub.ts).
plugins := env_var_or_default("ARRA_PLUGINS", env_var("HOME") + "/.arra/plugins")

default:
    @just --list

# parse every server file and check plugin.json is valid JSON
check:
    bun build --no-bundle index.ts hub-*.ts --outdir /tmp/arra-hub-check >/dev/null
    bun -e 'JSON.parse(require("fs").readFileSync("plugin.json","utf8"))' && echo "ok: server files parse, plugin.json is JSON"

# unit tests always; the comparison with core (net, tokens, fts, reply, wire, fail-closed, serve) when ARRA_CORE is found (they say "skip" when it is not)
test:
    bun test --isolate tests/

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
    rsync -a --exclude .git --exclude node_modules --exclude tests --exclude scripts ./ "$dest/"
    echo "installed: $dest (arra picks it up without a restart)"

# bump the CalVer version (yy.m.d-alpha.HMM) in plugin.json and package.json; `just calver --check` only prints
calver *ARGS:
    bun scripts/calver.ts {{ARGS}}
