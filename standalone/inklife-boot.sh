#!/bin/sh
# Detached and bounded. Never block Nickel boot or start twice in a boot.
export PATH=/usr/local/Kobo:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
base=/mnt/onboard/.adds/inklife
mkdir /tmp/inklife-boot-once 2>/dev/null || exit 0
(
 trap '' HUP
 for i in $(seq 1 60); do
  if grep -q ' /mnt/onboard vfat rw' /proc/mounts && [ -f "$base/start.sh" ] && timeout -s KILL 5 /usr/bin/qndb -m ndbCurrentView 2>/dev/null | grep -q View; then
   cd "$base" || exit 1
   [ ! -f disable-autostart ] || exit 0
   sha256sum -c /etc/inklife-boot.sha256 || exit 1
   [ -d /tmp/inklife-cycle ] || sh cycle.sh boot
   sh start.sh && echo started
   exit
  fi
  sleep 2
 done
 echo timeout
) </dev/null >/tmp/inklife-boot.log 2>&1 &
exit 0
