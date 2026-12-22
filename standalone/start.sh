#!/bin/sh
set -eu
dir=/mnt/onboard/.adds/inklife
bin=/tmp/inklife-arm
pidfile=/tmp/inklife-arm.pid
healthy(){ wget -q -T 1 -O - http://127.0.0.1:8787/health | grep -q '"inklife":true'; }
if [ "${1:-}" = stop ]; then
  if [ -f "$pidfile" ]; then
    pid=$(cat "$pidfile")
    if [ "$(readlink "/proc/$pid/exe" || true)" = "$bin" ]; then kill "$pid"; fi
  fi
  exit 0
fi
# Nickel can leave loopback unconfigured even while Wi-Fi is connected.
if ! ifconfig lo | grep -q '127[.]0[.]0[.]1'; then
  ifconfig lo 127.0.0.1 netmask 255.0.0.0 up
else
  ifconfig lo up
fi
healthy && exit 0
grep -q ' /mnt/onboard vfat rw' /proc/mounts || exit 1
cd /tmp
cp "$dir/inklife" "$bin.new"
chmod 700 "$bin.new"
mv "$bin.new" "$bin"
unset LD_PRELOAD
export GOMEMLIMIT=60MiB GOMAXPROCS=1
( trap '' HUP; exec "$bin" ) </dev/null >/tmp/inklife.log 2>&1 &
echo $! > "$pidfile"
for n in 1 2 3 4 5; do
  sleep 1
  healthy && exit 0
done
exit 1
