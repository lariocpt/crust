// crust — compile the binary, publish it to the artifact plane, then publish the thin npm
// launcher that resolves it.
//
// ONE ARTIFACT, TWO CHANNELS. The ~91 MB Bun-compiled ELF is published once to
// apps.in.drlario.org; both install routes then resolve that same file and verify the same
// sha256:
//
//   curl -fsSL https://apps.in.drlario.org/install.sh | bash -s -- crust
//   npm i -g crust --registry https://npm.in.drlario.org
//
// The npm package is a ~4 KB launcher, not the binary. 91 MB per version would sit against
// Verdaccio's 200 MB max_body_size and hard-lock the package to linux-x64.
//
// ORDER IS LOAD-BEARING: the binary must reach /srv/apps and be reindexed BEFORE the npm
// package is published, because the launcher resolves index.tsv. Publishing npm first ships
// a package that cannot install itself.
pipeline {
    agent any
    options {
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '20'))
    }
    environment {
        REGISTRY = 'https://npm.in.drlario.org'
    }
    stages {
        stage('Preflight') {
            steps {
                sh '''
                    set -eu
                    test -w /srv/apps || { echo "/srv/apps not writable"; exit 1; }
                    test -x /opt/publish/bin/apps-publish || { echo "apps-publish not mounted"; exit 1; }
                    test -d npm || { echo "npm/ staging template missing"; exit 1; }

                    # The lockfile used to carry baked AWS CodeArtifact URLs from a
                    # decommissioned account, which 401 and break the build inside a clean
                    # container. Fail here with a clear message rather than mid-compile.
                    if grep -q codeartifact bun.lock 2>/dev/null; then
                        echo "FAIL: bun.lock still references CodeArtifact. Regenerate it:"
                        echo "  rm bun.lock && BUN_CONFIG_REGISTRY=https://registry.npmjs.org bun install"
                        exit 1
                    fi
                '''
            }
        }
        stage('Version') {
            steps {
                sh '''
                    set -eu
                    BASE=$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' package.json | head -1) ; BASE=${BASE%-dev}
                    SHA=$(git rev-parse --short HEAD)

                    # The two planes version the same build differently, on purpose — see the
                    # header of publish/bin/apps-publish. semver ignores build metadata after
                    # `+` when ordering, so the registry cannot use the apps form; the shared
                    # short sha is what ties one back to the other, and it is what the npm
                    # launcher matches on to fetch ITS build rather than merely the latest.
                    echo "APPS_VERSION=${BASE}+${SHA}"            > version.env
                    echo "NPM_VERSION=${BASE}-ci.${BUILD_NUMBER}.${SHA}" >> version.env
                    cat version.env

                    # Provenance (audit G36): a published version must be checkable out
                    # from main. The dogfood found 0.2.0-ci.34.25195c9 — a sha that main
                    # cannot resolve, i.e. provenance nobody can check out. Record the
                    # ref the build was cut from, and refuse to publish what main cannot
                    # resolve. (If origin/main is unreachable entirely, warn loudly but
                    # do not block — an infra failure must not masquerade as provenance.)
                    GIT_BRANCH=$(git rev-parse --abbrev-ref HEAD)
                    echo "GIT_BRANCH=$GIT_BRANCH" >> version.env
                    if git fetch --quiet origin main 2>/dev/null; then MAIN_REF=FETCH_HEAD
                    elif git rev-parse --verify --quiet origin/main >/dev/null; then MAIN_REF=origin/main
                    else MAIN_REF=""; fi
                    if [ -n "$MAIN_REF" ] && git merge-base --is-ancestor "$SHA" "$MAIN_REF"; then
                        echo "provenance: $SHA on $GIT_BRANCH is reachable from $MAIN_REF"
                    elif [ -n "$MAIN_REF" ]; then
                        echo "FAIL: $SHA (branch $GIT_BRANCH) is not reachable from $MAIN_REF."
                        echo "A published version's provenance must be checkable out from main."
                        echo "Merge $GIT_BRANCH to main first, or do not publish this build."
                        exit 1
                    else
                        echo "WARN: cannot resolve origin/main — provenance of $SHA ($GIT_BRANCH) NOT verified"
                    fi
                '''
            }
        }
        stage('Test') {
            steps {
                sh '''
                    set -eu
                    # 600+ tests used to gate nothing: the pipeline went straight from
                    # Version to Compile and published whatever built. Same image and the
                    # same --frozen-lockfile as Compile, so a green build here is a real
                    # statement about the artifact that follows.
                    # --cpu-shares: this host also serves model inference at nice 0, and bun
                    # runs itself — and every child it spawns — at nice 20. Shares map to
                    # cgroup cpu.weight, which CFS honors across nice values, so the test
                    # container gets CPU when the box is oversubscribed instead of queueing
                    # behind the inference backlog. This did NOT fix the #107-#115 Ctrl-Z
                    # flake — that was the test's child matcher racing the syntax preflight,
                    # fixed in 24f9ab7 — but the weight is what keeps a nice-20 suite
                    # honestly scheduled on a busy host.
                    CID=$(docker create --cpu-shares 262144 -w /w oven/bun:1.4.4 sh -c '
                        set -eu
                        cd /w
                        bun install --frozen-lockfile --ignore-scripts
                        bun test
                        # Typecheck gates too: it was 27 errors deep for a long
                        # time, so it only became a gate once it reached zero.
                        bunx tsc --noEmit
                    ')
                    trap 'docker rm -f "$CID" >/dev/null 2>&1 || true' EXIT
                    docker cp "$PWD/." "$CID:/w" >/dev/null
                    docker start -a "$CID"
                '''
            }
        }
        stage('Compile') {
            steps {
                sh '''
                    set -eu
                    . ./version.env
                    rm -rf out && mkdir -p out

                    # Published as the file name `crust`, not `crust-bin`: install.sh installs a
                    # tool BY FILE NAME (`install -Dm0755 <tmp> $PREFIX/<file>`), so the basename
                    # here becomes the command name on every target machine.
                    #
                    # docker cp both ways — never -v "$PWD:/w" (workspace is a named volume).
                    # The tree must land AT /w, not /w/<something>: src/index.ts imports
                    # ../package.json for --version, so a wrong destination shape either fails to
                    # resolve or silently bakes the unstamped version into the binary.
                    COMMIT=$(git rev-parse HEAD)
                    CID=$(docker create -w /w -e COMMIT="$COMMIT" oven/bun:1.4.4 sh -c '
                        set -eu
                        cd /w
                        bun install --frozen-lockfile --ignore-scripts
                        bun -e '\\''const p=await Bun.file("package.json").json(); p.gitCommit=process.env.COMMIT; await Bun.write("package.json",JSON.stringify(p,null,2))'\\''
                        # --target is explicit: npm/package.json declares os:[linux] cpu:[x64],
                        # and without this an arm64 agent would publish an arm64 ELF under it.
                        bun build --compile --minify --bytecode --target=bun-linux-x64 \\
                            --outfile /w/out/crust src/index.ts
                    ')
                    trap 'docker rm -f "$CID" >/dev/null 2>&1 || true' EXIT

                    # Stamp the real version into the manifest the binary embeds, before building.
                    sed -i '0,/"version"/s|"version"[[:space:]]*:[[:space:]]*"[^"]*"|"version": "'"$APPS_VERSION"'"|' package.json
                    docker cp "$PWD/." "$CID:/w" >/dev/null
                    git checkout -- package.json   # keep the workspace honest for later stages

                    docker start -a "$CID"
                    docker cp "$CID:/w/out/crust" "$WORKSPACE/out/crust"
                    chmod 0755 out/crust

                    ls -lh out/crust
                    # Prove the binary is the one we think it is. Without this a wrong docker cp
                    # destination ships a binary reporting 0.1.0-dev and nobody notices.
                    got=$(./out/crust --version | tr -d "\\r")
                    echo "reported version: $got"
                    [ "$got" = "crust $APPS_VERSION" ] || { echo "FAIL: binary reports '$got', expected 'crust $APPS_VERSION'"; exit 1; }
                    ./out/crust --build-info | grep -F "$COMMIT"
                '''
            }
        }
        stage('Edition artifacts and readiness') {
            steps {
                sh '''
                    set -eu
                    . ./version.env
                    test -n "${CRUST_WEBSITE_DIR:-}" || { echo "FAIL: CRUST_WEBSITE_DIR required"; exit 1; }
                    test -n "${CRUST_WEBSITE_COMMIT:-}" || { echo "FAIL: approved full website SHA required"; exit 1; }
                    test -n "${CRUST_BUN_REDISTRIBUTION_DIR:-}" || { echo "FAIL: reviewed Bun materials required"; exit 1; }
                    test "$(uname -m)" = x86_64 || { echo "LAN loaded build currently requires linux-x64"; exit 1; }
                    COMMIT=$(git rev-parse HEAD)
                    CID=$(docker create -w /w -e APPS_VERSION="$APPS_VERSION" -e NPM_VERSION="$NPM_VERSION" -e COMMIT="$COMMIT" -e CRUST_WEBSITE_COMMIT="$CRUST_WEBSITE_COMMIT" oven/bun:1.4.4 sh -c '
                        set -eu
                        bun install --frozen-lockfile --ignore-scripts
                        (cd /website && bun install --frozen-lockfile --ignore-scripts)
                        export CRUST_WEBSITE_DIR=/website
                        export CRUST_BUN_REDISTRIBUTION_DIR=/materials
                        export CRUST_RELEASE_CHECK_BINARY=/w/out/crust
                        bun utils/release-readiness.ts
                        bun -e '\\''const p=await Bun.file("package.json").json(); p.version=process.env.APPS_VERSION; p.gitCommit=process.env.COMMIT; await Bun.write("package.json",JSON.stringify(p,null,2))'\\''
                        bun run build:loaded
                        test "$(out/crust-loaded/bin/crust --version)" = "crust $APPS_VERSION"
                        tar -czf out/crust-linux-x64-loaded.tar.gz -C out/crust-loaded .
                        bun -e '\\''const p=await Bun.file("package.json").json(); p.version=process.env.NPM_VERSION; await Bun.write("package.json",JSON.stringify(p,null,2))'\\''
                        bun run build:bun
                        CRUST_SOURCE=apps bun packages/crust-loaded/stage-npm.ts
                        cp -r packages/site out/site
                    ')
                    trap 'docker rm -f "$CID" >/dev/null 2>&1 || true' EXIT
                    docker cp "$PWD/." "$CID:/w" >/dev/null
                    docker cp "$CRUST_WEBSITE_DIR/." "$CID:/website" >/dev/null
                    docker cp "$CRUST_BUN_REDISTRIBUTION_DIR/." "$CID:/materials" >/dev/null
                    docker start -a "$CID"
                    docker cp "$CID:/w/out/." "$WORKSPACE/out"
                '''
            }
        }
        stage('Publish binary') {
            steps {
                sh '''
                    set -eu
                    . ./version.env
                    # Retention is applied here (KEEP_VERSIONS, default 5). At ~91 MB a build,
                    # /srv/apps/tools/crust would otherwise grow without bound.
                    /opt/publish/bin/apps-publish bin crust "$APPS_VERSION" "$WORKSPACE/out/crust"

                    grep -q "	crust	$APPS_VERSION	" /srv/apps/index.tsv \
                        || { echo "FAIL: $APPS_VERSION is not in index.tsv"; exit 1; }
                    echo "--- crust rows in index.tsv ---"
                    awk -F'\\t' '$1=="tool" && $2=="crust"' /srv/apps/index.tsv

                    # The file basename is the platform asset name; this is a directory
                    # archive, NOT an executable for the generic curl installer.
                    /opt/publish/bin/apps-publish bin crust-loaded "$APPS_VERSION" "$WORKSPACE/out/crust-linux-x64-loaded.tar.gz"
                    ROW=$(awk -F'\\t' -v v="$APPS_VERSION" '$1=="tool" && $2=="crust-loaded" && $3==v && $4=="crust-linux-x64-loaded.tar.gz" && $7 !~ /\\/latest\\// {print $5 "\\t" $7}' /srv/apps/index.tsv)
                    test -n "$ROW" || { echo "FAIL: exact loaded archive row missing"; exit 1; }
                    EXPECTED=$(printf '%s' "$ROW" | cut -f1)
                    LOCATION=$(printf '%s' "$ROW" | cut -f2)
                    test "$EXPECTED" = "$(sha256sum out/crust-linux-x64-loaded.tar.gz | cut -d' ' -f1)"
                    curl -fsSL "https://apps.in.drlario.org/${LOCATION#/}" -o out/loaded-published.tar.gz
                    test "$EXPECTED" = "$(sha256sum out/loaded-published.tar.gz | cut -d' ' -f1)"
                '''
            }
        }
        stage('Publish npm') {
            steps {
                // credentials-binding masks the value in the rendered console, but Jenkins'
                // durable-task runs `sh -xe`, so the trace would still write the token to the
                // output file inside jenkins_home. `set +x` below is what actually keeps it out.
                withCredentials([string(credentialsId: 'verdaccio-npm-token', variable: 'NPM_TOKEN')]) {
                    sh '''
                        set -eu
                        . ./version.env

                        rm -rf npmstage && cp -r npm npmstage
                        # Agent skills ride along in the tarball (package.json "files" lists skills/).
                        cp -r skills npmstage/skills
                        sed -i '0,/"version"/s|"version"[[:space:]]*:[[:space:]]*"[^"]*"|"version": "'"$NPM_VERSION"'"|' npmstage/package.json

                        # The token never appears in argv (visible in `ps` on the host) and never
                        # in the log: written with tracing off, then moved into the container by
                        # docker cp rather than passed as --env or a bind mount.
                        set +x
                        umask 077
                        printf '//npm.in.drlario.org/:_authToken=%s\\nregistry=%s\\n' "$NPM_TOKEN" "$REGISTRY" > npmstage/.npmrc
                        set -x

                        # No --registry flag: the staged .npmrc carries both the registry and
                        # the auth line, so the URL cannot drift between the two and the token
                        # stays out of the container's argv.
                        # --add-host: npm.in.drlario.org is LAN-only DNS (dnsmasq); a
                        # sibling container on the default bridge falls back to public
                        # resolvers and gets ENOTFOUND. Caddy publishes 443 on the host,
                        # so the host-gateway IP terminates TLS for the wildcard cert.
                        CID=$(docker create -w /w --add-host npm.in.drlario.org:host-gateway node:22-bookworm-slim sh -c 'set -eu; cd /w; npm publish')
                        trap 'docker rm -f "$CID" >/dev/null 2>&1 || true; rm -f npmstage/.npmrc' EXIT
                        docker cp "$PWD/npmstage/." "$CID:/w" >/dev/null
                        docker start -a "$CID" || {
                            echo "publish failed — if this is 403/ENEEDAUTH, the verdaccio-npm-token credential is wrong or the htpasswd user was never created"
                            exit 1
                        }
                        rm -f npmstage/.npmrc
                    '''
                }
            }
        }
        stage('Publish site and edition packages') {
            steps {
                withCredentials([string(credentialsId: 'verdaccio-npm-token', variable: 'NPM_TOKEN')]) {
                    sh '''
                        set -eu
                        . ./version.env
                        set +x
                        umask 077
                        printf '//npm.in.drlario.org/:_authToken=%s\\nregistry=%s\\n' "$NPM_TOKEN" "$REGISTRY" > out/edition.npmrc
                        set -x
                        CID=$(docker create -w /w --add-host npm.in.drlario.org:host-gateway node:22-bookworm-slim sh -c '
                            set -eu
                            export NPM_CONFIG_USERCONFIG=/w/edition.npmrc
                            version=$(node -p "require(process.argv[1]).version" ./site/package.json)
                            if npm view "@lariocpt/crust-site@$version" version >/dev/null 2>&1; then
                                test "$(npm view "@lariocpt/crust-site@$version" crust.siteAdapter)" = 1
                            else
                                (cd site && npm publish --access public)
                            fi
                            for dir in crust-bun npm-loaded; do
                                (cd "$dir" && npm publish --access public --tag ci)
                            done
                        ')
                        trap 'docker rm -f "$CID" >/dev/null 2>&1 || true; rm -f out/edition.npmrc' EXIT
                        docker cp "$PWD/out/." "$CID:/w" >/dev/null
                        docker start -a "$CID"
                        rm -f out/edition.npmrc
                    '''
                }
            }
        }
        stage('Verify') {
            steps {
                sh '''
                    set -eu
                    . ./version.env

                    # The curl|bash channel can see it.
                    curl -fsSL https://apps.in.drlario.org/install.sh | bash -s -- --list | grep -q crust \
                        || { echo "FAIL: crust is not listed by install.sh"; exit 1; }

                    # The npm channel can see it, and the tarball really is a thin launcher.
                    docker run --rm --add-host npm.in.drlario.org:host-gateway node:22-bookworm-slim \
                        npm view "crust@$NPM_VERSION" dist.unpackedSize --registry "$REGISTRY"
                    echo "published crust $NPM_VERSION (npm) / $APPS_VERSION (apps)"
                '''
            }
        }
    }
}
