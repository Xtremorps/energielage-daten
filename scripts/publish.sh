#!/usr/bin/env bash
# Veröffentlicht Dateien aus out/v1 auf dem Branch "data" (GitHub Pages).
# Nur bei inhaltlicher Änderung (generatedAt zählt nicht). Der Branch enthält immer
# genau einen Commit, damit das Repository nicht mit jeder Aktualisierung wächst.
# Laufen zwei Jobs gleichzeitig, verhindert --force-with-lease, dass einer die Datei
# des anderen überschreibt: Dann wird neu aufgebaut und erneut versucht.
# Aufruf: scripts/publish.sh "Commit-Nachricht" datei1.json [datei2.json ...]
set -euo pipefail
msg="$1"; shift
branch="${DATA_BRANCH:-data}"

git config --global user.name "energielage-daten"
git config --global user.email "41898282+github-actions[bot]@users.noreply.github.com"

for attempt in 1 2 3 4 5; do
  tree=$(mktemp -d)
  base=""
  if git fetch -q origin "$branch" 2>/dev/null; then
    base=$(git rev-parse FETCH_HEAD)
    git archive FETCH_HEAD | tar -x -C "$tree"
  fi
  mkdir -p "$tree/v1"

  changed=()
  for f in "$@"; do
    new="out/v1/$f"
    [ -f "$new" ] || { echo "Übersprungen (nicht erzeugt): $f"; continue; }
    if [ -f "$tree/v1/$f" ] && cmp -s <(jq -S 'del(.generatedAt)' "$tree/v1/$f") <(jq -S 'del(.generatedAt)' "$new"); then
      continue
    fi
    cp "$new" "$tree/v1/$f"
    changed+=("$f")
  done

  if [ ${#changed[@]} -eq 0 ]; then
    echo "Keine neuen Daten."
    exit 0
  fi
  touch "$tree/.nojekyll" # GitHub Pages liefert die Dateien unverändert aus

  rm -rf publish
  git worktree prune
  git worktree add -q --orphan -b "publish-$$-$attempt" publish
  cp -a "$tree/." publish/
  (
    cd publish
    git add -A
    git commit -qm "$msg (${changed[*]})"
  )
  if (cd publish && git push -q --force-with-lease="$branch:$base" origin "HEAD:$branch"); then
    echo "Veröffentlicht: ${changed[*]}"
    exit 0
  fi
  echo "Branch $branch hat sich zwischenzeitlich geändert – neuer Versuch ($attempt)."
  sleep $((attempt * 3))
done
echo "::error::Veröffentlichen fehlgeschlagen."
exit 1
