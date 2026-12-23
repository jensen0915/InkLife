#!/bin/sh
# One-shot test (three rounds) or repeating 50/3. Volatile, never starts at boot.
set -eu
base=/mnt/onboard/.adds/inklife
lock=/tmp/inklife-cycle
r=/sys/class/rtc/rtc1
case "${1:-}" in
 stop) if [ -d "$lock" ]; then touch "$lock/stop"; fi; echo '已要求停止循環'; exit 0;;
 test|run)
  [ "$(cat /sys/class/power_supply/mc13892_bat/capacity)" -gt 15 ] || { echo '電量須高於 15%'; exit 1; }
  [ "$(cat /sys/class/input/event0/device/name)" = gpio-keys ] && [ "$(cat /sys/class/input/event1/device/name)" = cyttsp5_mt ] && [ "$(cat "$r/device/power/wakeup")" = enabled ] || exit 1
  test -z "$(cat "$r/wakealarm")" || exit 1
  sh "$base/start.sh"
  mkdir "$lock" || { echo '循環已啟動'; exit 1; }
  cp "$base/cycle.sh" "$lock/worker.sh" || { rmdir "$lock"; exit 1; }
  (trap '' HUP; exec sh "$lock/worker.sh" worker "$1") </dev/null >/tmp/inklife-cycle.log 2>&1 &
  echo '即將休眠，喚醒後觸控可停止循環'
  exit 0;;
 worker) ;;
 *) exit 1;;
esac
trap '' HUP
nap=3000
awake=180
case "$2" in test) nap=120; awake=60;; run) ;; *) exit 1;; esac
# RTC1 is separate from Nickel's RTC0 maintenance alarm.
alarm=''
touchpid=''
finish(){
 if [ -n "$touchpid" ]; then kill "$touchpid" 2>/dev/null || true; fi
 if [ -n "$alarm" ] && [ "$(cat "$r/wakealarm")" = "$alarm" ]; then echo 0 > "$r/wakealarm"; fi
 rm -f "$lock/worker.sh" "$lock/stop" "$lock/update" "$lock/active" "$lock/round" "$lock/key" "$lock/sleeping"
 rmdir "$lock"
 echo "$(date +%s) stopped"
}
trap finish EXIT
trap 'exit 1' TERM INT
guard(){
 test ! -e "$lock/stop" && grep -q ' /mnt/onboard vfat rw' /proc/mounts &&
 [ "$(cat /sys/class/power_supply/mc13892_bat/capacity)" -gt 15 ] &&
 wget -q -T 2 -O - http://127.0.0.1:8787/health | grep -q inklife
}
buttons(){ awk '/gpio-mxc.*(PageUp|PageDown|Hall|Power)$/{s+=$2}END{print s+0}' /proc/interrupts; }
wake_screen(){
 [ "$(qndb -m ndbCurrentView)" = FullScreenDragonPowerView ] || return 1
 [ "$(cat /sys/class/input/event0/device/name)" = gpio-keys ] || return 1
 for val in 1 0;do
 printf '\000\000\000\000\000\000\000\000\001\000\164\000' > "$lock/key"
 if [ "$val" = 1 ];then printf '\001';else printf '\000';fi >> "$lock/key"
 dd if=/dev/zero bs=19 count=1 2>/dev/null >> "$lock/key"
 cat "$lock/key" > /dev/input/event0
 usleep 120000
 done
 rm -f "$lock/key"
}
sleep 6
round=0
while guard; do
 round=$((round+1))
 [ -z "$(cat "$r/wakealarm")" ] || exit 1
 before=$(buttons)
 t=$(date +%s)
 alarm=$(($(cat "$r/since_epoch")+nap))
 echo "$alarm" > "$r/wakealarm"
 [ "$(cat "$r/wakealarm")" = "$alarm" ] || exit 1
 echo "$t sleep=$nap alarm=$alarm round=$round"
 touch "$lock/active" "$lock/sleeping"
 qndb -m pwrSleep
 sleep 3
 while :;do
   n=$(date +%s)
   [ "$before" = "$(buttons)" ] && [ ! -e "$lock/stop" ] || exit 0
   [ $((n-t)) -lt $((nap-1)) ] || break
   [ "$(qndb -m ndbCurrentView)" = FullScreenDragonPowerView ] || exit 1
   sleep 2
 done
 echo "$n rtc elapsed=$((n-t)) view=$(qndb -m ndbCurrentView)"
 guard || exit 1
 [ $((n-t)) -le $((nap+30)) ] || exit 1
 wake_screen || exit 1
 sleep 3
 view=$(qndb -m ndbCurrentView)
 echo "$(date +%s) woke=$view"
 case "$view" in
  HomePageView|N3BrowserView) ;;
  *) exit 1;;
 esac
 dd if=/dev/input/event1 of=/dev/null bs=16 count=1 2>/dev/null &
 touchpid=$!
 qndb -m wfmConnectWirelessSilently || true
 printf %s "$t" > "$lock/round"
 qndb -m bwmOpenBrowser false "http://127.0.0.1:8787/?cycle=$t"
 for i in $(seq 1 12);do
  grep -q '^eth0[[:space:]]*00000000' /proc/net/route && break
  sleep 1
 done
 echo "$(date +%s) update requested"
 sleep 3
 touch "$lock/update"
 while [ "$(date +%s)" -lt $((n+awake)) ]; do
   sleep 1
   kill -0 "$touchpid" 2>/dev/null && [ ! -e "$lock/stop" ] && [ "$before" = "$(buttons)" ] || { echo interaction; exit 0; }
 done
 kill "$touchpid" 2>/dev/null || true
 touchpid=''
 if [ "$2" = test ] && [ "$round" -ge 3 ]; then exit 0; fi
done
