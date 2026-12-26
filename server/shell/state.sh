#!/bin/bash
# Keeps what was installed in the container: only files that differ from the image,
# stored on the `state` branch of the PRIVATE workspace repo.
#   state.sh save | restore      (needs STATE_REPO)
set -o pipefail
BOX=${BOX:-box}
DIR=$HOME/.box-state
MAX=$((1500 * 1024 * 1024))
mkdir -p "$DIR"
exec 9> "$DIR/lock"; flock 9
root() { docker exec -i -u root "$BOX" "$@"; }

if [ "$1" = restore ]; then
  git ls-remote --exit-code "$STATE_REPO" refs/heads/state > /dev/null; rc=$?
  [ $rc = 2 ] && exit 0          # nothing saved yet
  [ $rc = 0 ] || exit 1
  rm -rf "$DIR/in"
  git clone -q --depth 1 -b state "$STATE_REPO" "$DIR/in" || exit 1
  tr '\n' '\0' < "$DIR/in/deleted" | root xargs -0 -r rm -rf -- || exit 1
  cat "$DIR/in"/files.* | zstd -dc | root tar --numeric-owner -xpf - -C / || exit 1
  echo "restored installed packages"
  exit 0
fi

docker diff "$BOX" > "$DIR/diff" || exit 1
skip='^. /(.dockerenv|usr/sbin/docker-init|tmp|run|proc|dev|sys|var/tmp|var/log|var/cache|var/lib/apt/lists|home/runner/workspace|home/runner/work|home/runner/\.cache)(/|$)'
grep -Ev "$skip" "$DIR/diff" | grep '^[AC] ' | cut -c4- > "$DIR/changed"
grep -Ev "$skip" "$DIR/diff" | grep '^D ' | cut -c3- > "$DIR/deleted"
sig=$( { cat "$DIR/deleted"; tr '\n' '\0' < "$DIR/changed" | docker exec -i -u root -w / "$BOX" xargs -0 -r stat -c '%n %s %Y' 2>/dev/null; } | sha256sum)
[ "$sig" = "$(cat "$DIR/sig" 2>/dev/null)" ] && exit 0

rm -rf "$DIR/out"; mkdir -p "$DIR/out"
tr '\n' '\0' < "$DIR/changed" | docker exec -i -u root -w / "$BOX" tar --numeric-owner --null --no-recursion --ignore-failed-read -T - -cf - 2>/dev/null \
  | zstd -q -3 | split -b 90M - "$DIR/out/files."
rc=("${PIPESTATUS[@]}")
[ "${rc[1]}" -le 1 ] && [ "${rc[2]}" = 0 ] && [ "${rc[3]}" = 0 ] || exit 1
[ "$(du -sb "$DIR/out" | cut -f1)" -le $MAX ] || { echo "WARN: installed files too big to save"; exit 1; }
cp "$DIR/deleted" "$DIR/out/deleted"
cd "$DIR/out" && git init -q -b state && git add -A && git -c user.name=vscode-lite -c user.email=vscode-lite@localhost commit -qm state \
  && git push -q -f "$STATE_REPO" state && echo "$sig" > "$DIR/sig" && echo "saved installed packages"
