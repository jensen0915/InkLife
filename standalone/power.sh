#!/bin/sh
# Modes run from NickelMenu. Only switch wireless through Nickel.
set -eu
qndb(){ timeout -s KILL 5 /usr/bin/qndb "$@"; }
cd /mnt/onboard/.adds/inklife
grep -q ' /mnt/onboard vfat rw' /proc/mounts || exit 1
mode=${1:-status}
old=$(cat power.mode 2>/dev/null || echo manual)
conf='/mnt/onboard/.kobo/Kobo/Kobo eReader.conf'
online(){ grep -q '^eth0[[:space:]]*00000000' /proc/net/route; }
case "$mode" in
 reconnect|manual-wake)
   case "$old" in smart|desk) ;; *) exit 0;; esac
   online && exit 0
   view=$(qndb -m ndbCurrentView) || exit 3
   case "$view" in *Power*|*Sleep*|*Lock*) exit 3;; *View) ;; *) exit 3;; esac
   if [ "$mode" = manual-wake ]; then
     [ ! -d /tmp/inklife-cycle ] && grep -q ' standby ' offline-status || exit 3
     qndb -m wfmSetAirplaneMode enable >/dev/null || exit 1
   fi
   qndb -m wfmConnectWirelessSilently >/dev/null
   for n in 1 2 3 4 5 6 7 8 9 10 11 12; do
     [ ! -d /tmp/inklife-cycle ] || exit 3
     sleep 1
     online && exit 0
   done
   exit 1;;
 smart|eco|desk) ;;
 *) exit 1;;
esac
notice=''
if [ "$mode" != "$old" ] && { [ "$old" = desk ] || [ "$mode" = desk ]; }; then
 if [ "$mode" = desk ]; then
   grep -E '^(AutoSleepMinutes|FrontLightLevel)=[0-9]+$' "$conf" > power.orig.tmp
   test "$(wc -l < power.orig.tmp)" -eq 2
   mv power.orig.tmp power.orig
   minutes=0
   light=0
 else
   minutes=$(sed -n 's/^AutoSleepMinutes=\([0-9][0-9]*\)$/\1/p' power.orig)
   light=$(sed -n 's/^FrontLightLevel=\([0-9][0-9]*\)$/\1/p' power.orig)
   test -n "$minutes" && test -n "$light" || exit 1
 fi
 sed -e "s/^AutoSleepMinutes=.*/AutoSleepMinutes=$minutes/" -e "s/^FrontLightLevel=.*/FrontLightLevel=$light/" "$conf" > power.conf.tmp
 grep -qx "AutoSleepMinutes=$minutes" power.conf.tmp
 grep -qx "FrontLightLevel=$light" power.conf.tmp
 mv power.conf.tmp "$conf"
 notice='。請重新開機套用休眠及前光設定'
fi
echo "$mode" > power.mode.tmp
mv power.mode.tmp power.mode
sync
case "$mode" in
 eco) echo "省電模式：不主動重連$notice";;
 smart) echo "智慧模式：開啟獨立版後喚醒重連$notice";;
 desk) echo "桌面模式：取消自動休眠、前光關閉$notice";;
esac
