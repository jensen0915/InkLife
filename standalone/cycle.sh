#!/bin/sh
# Repeating updates, offline sleep-image rotation, and one-shot tests.
set -eu
base=/mnt/onboard/.adds/inklife
lock=/tmp/inklife-cycle
r=/sys/class/rtc/rtc1
qndb(){ timeout -s KILL 5 /usr/bin/qndb "$@"; }
status_code(){
 previous=''
 [ ! -f "$base/offline-status" ] || previous=$(cat "$base/offline-status")
 previous=${previous#* }
 printf '%s\n' "${previous%% *}"
}
status(){
 code=$1
 next=${2:-0}
 previous=''
 [ ! -f "$base/offline-status" ] || previous=$(cat "$base/offline-status")
 [ "${previous#* }" != "$code $next" ] || return 0
 line="$(date +%s) $code $next"
 printf '%s\n' "$line" > "$base/offline-status.$$" || return 1
 mv -f "$base/offline-status.$$" "$base/offline-status" || return 1
 case "$code" in armed|rotating|waking|settling|sleeping|standby|stopped) sync; return;; esac
 events="$base/offline-events.log"
 if [ -f "$events" ]; then tail -n 63 "$events"; fi > "$events.$$" || return 1
 printf '%s\n' "$line" >> "$events.$$" || return 1
 mv -f "$events.$$" "$events" || return 1
 sync
}
report(){
 case "${mode:-}" in
  offline|offline-test)
   [ ! -e "$lock/stop" ] || return 0
   status "$@" || return 1
   [ ! -e "$lock/stop" ] || status stopped;;
 esac
}
reject(){ report "$1"; shift; echo "$*"; exit 1; }
power_ready(){ [ "$(cat /sys/class/power_supply/mc13892_bat/capacity)" -gt 15 ]; }
wifi_off(){
 ! grep -q '^eth0[[:space:]]*00000000' /proc/net/route &&
 ! ifconfig eth0 2>/dev/null | grep -E '(^|[[:space:]])UP([[:space:]]|$)' >/dev/null
}
power_view(){ [ "$(qndb -m ndbCurrentView)" = FullScreenDragonPowerView ]; }
mounted_rw(){ grep -q ' /mnt/onboard vfat rw' /proc/mounts; }
rotation_ready(){
 wget -q -T 2 -O - http://127.0.0.1:8787/api/sleep/rotation | grep -Eq '"mode"[[:space:]]*:[[:space:]]*"(ordered|random)"'
}
case "${1:-}" in
 boot)
  previous=$(status_code)
  case "$previous" in
   armed|rotating|waking|settling|sleeping) status "interrupted-$previous";;
   '')
    if [ -f "$base/offline-enabled" ] && [ "$(cat "$base/offline-enabled")" = 1 ]; then status standby; fi;;
  esac
  exit 0;;
 stop)
  if [ -d "$lock" ]; then touch "$lock/stop"; fi
  rm -f "$base/offline-enabled"
  status stopped
  echo '已要求停止循環'
  exit 0;;
 test|run|offline|offline-test|resume)
  action=$1
  mode=$action
  [ ! -d "$lock" ] || { echo '循環已啟動'; exit 1; }
  if [ "$action" = resume ]; then
   mode=offline
   [ -f "$base/offline-enabled" ] && [ "$(cat "$base/offline-enabled")" = 1 ] || exit 0
   [ "$(status_code)" = standby ] || exit 0
   view=$(qndb -m ndbCurrentView) || reject sleep-error '無法查詢休眠畫面'
   [ "$view" = FullScreenDragonPowerView ] || exit 0
  fi
  mounted_rw || exit 1
  power_ready || reject low-battery '電量須高於 15%'
  [ "$(cat /sys/class/input/event0/device/name)" = gpio-keys ] && [ "$(cat /sys/class/input/event1/device/name)" = cyttsp5_mt ] && [ "$(cat "$r/device/power/wakeup")" = enabled ] || reject unavailable '無法使用輸入裝置或 RTC 喚醒'
  current_alarm=$(cat "$r/wakealarm") || reject rtc-error '無法讀取 RTC'
  [ -z "$current_alarm" ] || reject rtc-busy 'RTC 已有排程'
  if [ "$action" != resume ]; then
   sh "$base/start.sh"
  fi
  minutes=30
  case "$mode" in
   offline|offline-test)
    if [ "$mode" = offline ] && [ -e "$base/offline-minutes" ]; then
     minutes=$(cat "$base/offline-minutes")
     case "$minutes" in ''|*[!0-9]*|?????*) reject unavailable '輪播間隔須為 5 至 1440 分鐘';; esac
     minutes=$(printf '%s' "$minutes" | sed 's/^0*//')
     [ -n "$minutes" ] && [ "$minutes" -ge 5 ] && [ "$minutes" -le 1440 ] || reject unavailable '輪播間隔須為 5 至 1440 分鐘'
    fi
    rotation_ready || reject rotation-error '請先設定順序或隨機輪播';;
  esac
  mkdir "$lock" || { echo '循環已啟動'; exit 1; }
  cp "$base/cycle.sh" "$lock/worker.sh" || { rmdir "$lock"; exit 1; }
  case "$mode" in
   offline|offline-test)
    if [ "$action" = resume ] && [ ! -f "$base/offline-enabled" ]; then
     rm -f "$lock/worker.sh"
     rmdir "$lock"
     exit 0
    fi
    touch "$lock/active" "$lock/offline";;
   run)
    if [ -e "$base/offline-enabled" ]; then
     rm -f "$base/offline-enabled"
     status stopped
    fi;;
  esac
  (trap '' HUP; exec sh "$lock/worker.sh" worker "$mode" "$minutes" "$action") </dev/null >/tmp/inklife-cycle.log 2>&1 &
  if [ "$mode" = offline ]; then echo "每 $minutes 分鐘換圖，喚醒後待命"; else echo '即將休眠，喚醒後觸控可停止循環'; fi
  exit 0;;
 worker) ;;
 *) exit 1;;
esac
trap '' HUP
mode=$2
action=${4:-$mode}
reason=unavailable
nap=3000
awake=180
case "$2" in
 test) nap=120; awake=60;;
 run) ;;
 offline)
  case "${3:-}" in ''|0*|*[!0-9]*|?????*) exit 1;; esac
  [ "$3" -ge 5 ] && [ "$3" -le 1440 ] || exit 1
  nap=$(($3*60));;
 offline-test) nap=60;;
 *) exit 1;;
esac
# RTC1 is separate from Nickel's RTC0 maintenance alarm.
alarm=''
touchpid=''
clear_alarm(){
 if [ -n "$alarm" ] && [ "$(cat "$r/wakealarm")" = "$alarm" ]; then echo 0 > "$r/wakealarm" || return 1; fi
 alarm=''
}
finish(){
 if [ -n "$touchpid" ]; then kill "$touchpid" 2>/dev/null || true; fi
 clear_alarm || reason=rtc-error
 if [ ! -e "$lock/stop" ]; then report "$reason" || true; fi
 rm -f "$lock/worker.sh" "$lock/stop" "$lock/update" "$lock/active" "$lock/round" "$lock/key" "$lock/sleeping" "$lock/offline" "$lock/offline-request" "$lock/offline-request.tmp" "$lock/offline-result"
 rmdir "$lock"
 echo "$(date +%s) stopped"
}
trap finish EXIT
trap 'exit 1' TERM INT
guard(){
 test ! -e "$lock/stop" && mounted_rw &&
 power_ready &&
 wget -q -T 2 -O - http://127.0.0.1:8787/health | grep -q inklife
}
buttons(){ awk '/gpio-mxc.*(PageUp|PageDown|Hall|Power)$/{s+=$2}END{print s+0}' /proc/interrupts; }
wake_screen(){
 case "$mode" in
  offline|offline-test) offline_power_view;;
  *) power_view || return 1;;
 esac
 [ "$(cat /sys/class/input/event0/device/name)" = gpio-keys ] || return 1
 for val in 1 0;do
 printf '\000\000\000\000\000\000\000\000\001\000\164\000' > "$lock/key"
 if [ "$val" = 1 ];then printf '\001';else printf '\000';fi >> "$lock/key"
 dd if=/dev/zero bs=19 count=1 2>/dev/null >> "$lock/key"
 cat "$lock/key" > /dev/input/event0 || return 1
 usleep 120000
 done
 rm -f "$lock/key"
}
fail(){ reason=$1; shift; echo "$(date +%s) $*"; exit 1; }
interaction(){ reason=standby; echo interaction; exit 0; }
foreground(){
 case "$1" in *Power*|*Sleep*|*Lock*) return 1;; *View) return 0;; *) return 1;; esac
}
offline_check(){
 [ "$before" = "$(buttons)" ] && [ ! -e "$lock/stop" ] || interaction
 if [ -n "$touchpid" ]; then kill -0 "$touchpid" 2>/dev/null || interaction; fi
 mounted_rw || fail unavailable 'onboard storage unavailable'
 power_ready || fail low-battery 'battery below threshold'
 wifi_off || fail wifi-active 'wireless reconnected'
}
offline_view(){
 view=$(qndb -m ndbCurrentView) || fail sleep-error 'cannot query Nickel view'
 [ -n "$view" ] || fail sleep-error 'Nickel returned an empty view'
}
offline_power_view(){
 offline_view
 offline_check
 [ "$view" = FullScreenDragonPowerView ] || interaction
}
watch_touch(){
 dd if=/dev/input/event1 of=/dev/null bs=16 count=1 2>/dev/null &
 touchpid=$!
}
stop_touch(){
 if [ -n "$touchpid" ]; then
  kill "$touchpid" 2>/dev/null || true
  touchpid=''
 fi
}
offline_render(){
 offline_check
 reason=rotation-error
 report rotating
 rm -f "$lock/offline-result"
 printf '%s' "$1" > "$lock/offline-request.tmp"
 mv "$lock/offline-request.tmp" "$lock/offline-request"
 for i in $(seq 1 20); do
  offline_check
  if [ "$1" = next ]; then
   offline_power_view
  else
   offline_view
   foreground "$view" || interaction
  fi
  [ ! -e "$lock/offline-request" ] && [ -f "$lock/offline-result" ] && break
  sleep 1
 done
 [ ! -e "$lock/offline-request" ] && [ -f "$lock/offline-result" ] || fail rotation-error 'offline rotation timed out'
 [ "$(cat "$lock/offline-result")" = ok ] || fail rotation-error 'offline rotation failed'
 rm -f "$lock/offline-result"
 offline_check
}
offline_rotate(){
 offline_power_view
 offline_render next
 reason=sleep-error
 report waking
 watch_touch
 wake_screen || fail sleep-error 'offline wake failed'
 for i in $(seq 1 5); do
  offline_view
  offline_check
  foreground "$view" && break
  sleep 1
 done
 foreground "$view" || fail sleep-error 'offline foreground unavailable'
 settled_view=$view
 report settling
 # Maintain four full seconds of foreground time and keep watching for input.
 for i in 1 2 3 4; do
  sleep 1
  offline_view
  offline_check
  [ "$view" = "$settled_view" ] || interaction
 done
 touch_status=/sys/bus/i2c/devices/1-0024/sleep_status
 if [ -e "$touch_status" ]; then
  [ "$(cat "$touch_status")" = on ] || fail touch-error 'touch controller is not awake'
 fi
 echo "$(date +%s) offline rotation applied view=$view"
}
offline_sleep(){
 reason=sleep-error
 report sleeping
 offline_view
 offline_check
 foreground "$view" || interaction
 [ -z "${settled_view:-}" ] || [ "$view" = "$settled_view" ] || interaction
 qndb -m pwrSleep || fail sleep-error 'offline sleep failed'
 for i in 1 2 3 4 5 6 7 8; do
  offline_view
  offline_check
  if [ "$view" = FullScreenDragonPowerView ]; then
   stop_touch
   return 0
  fi
  sleep 1
 done
 fail sleep-error 'offline sleep did not return to PowerView'
}
[ "$action" = resume ] || sleep 6
case "$2" in
 offline|offline-test)
  power_ready || fail low-battery 'battery below threshold'
  guard || fail unavailable 'offline guard failed'
  rotation_ready || fail rotation-error 'offline rotation unavailable'
  before=$(buttons)
  if [ "$action" = resume ]; then
   offline_view
   [ "$view" = FullScreenDragonPowerView ] || interaction
   [ -f "$base/offline-enabled" ] && [ "$(cat "$base/offline-enabled")" = 1 ] || interaction
  else
   offline_view
   foreground "$view" || fail sleep-error 'offline foreground unavailable'
   watch_touch
  fi
  if [ "$action" != resume ] || ! wifi_off; then
   # NickelDBus passes the action to nickel_wifi, despite the method name.
   [ ! -e "$lock/stop" ] || interaction
   qndb -m wfmSetAirplaneMode disable || fail wifi-active 'cannot switch off wireless'
   for i in $(seq 1 10); do
    [ "$before" = "$(buttons)" ] && [ ! -e "$lock/stop" ] || interaction
    if [ "$action" = resume ]; then
     offline_view
     [ "$view" = FullScreenDragonPowerView ] || interaction
    elif ! kill -0 "$touchpid" 2>/dev/null; then
     interaction
    fi
    wifi_off && break
    sleep 1
   done
   wifi_off || fail wifi-active 'wireless remained enabled'
   echo "$(date +%s) offline wireless disabled"
  fi
  if [ "$action" != resume ]; then offline_render current; fi
  ;;
esac
round=0
while :; do
 reason=unavailable
 guard || exit 1
 round=$((round+1))
 current_alarm=$(cat "$r/wakealarm") || fail rtc-error 'cannot read RTC alarm'
 [ -z "$current_alarm" ] || fail rtc-busy 'RTC already scheduled'
 case "$2" in
  offline|offline-test) offline_check;;
  *) before=$(buttons);;
 esac
 t=$(date +%s)
 rtc_now=$(cat "$r/since_epoch") || fail rtc-error 'cannot read RTC time'
 case "$rtc_now" in ''|*[!0-9]*) fail rtc-error 'invalid RTC time';; esac
 candidate=$((rtc_now+nap))
 echo "$candidate" > "$r/wakealarm" || fail rtc-error 'cannot write RTC alarm'
 alarm=$candidate
 [ "$(cat "$r/wakealarm")" = "$alarm" ] || fail rtc-error 'RTC did not accept alarm'
 echo "$t sleep=$nap alarm=$alarm round=$round"
 touch "$lock/active" "$lock/sleeping"
 case "$2" in
  offline|offline-test)
   if [ "$action" = resume ] && [ "$round" -eq 1 ]; then
    offline_power_view
   else
    offline_sleep
   fi
   if [ "$action" = offline ] && [ "$round" -eq 1 ]; then
    printf '1\n' > "$base/offline-enabled.$$"
    mv -f "$base/offline-enabled.$$" "$base/offline-enabled"
    if [ -e "$lock/stop" ]; then rm -f "$base/offline-enabled"; interaction; fi
   fi
   reason=sleep-error
   report armed "$((t+nap))";;
  *) qndb -m pwrSleep;;
 esac
 sleep 3
 while :;do
   n=$(date +%s)
   [ "$before" = "$(buttons)" ] && [ ! -e "$lock/stop" ] || interaction
   case "$2" in offline|offline-test) offline_power_view;; esac
   [ $((n-t)) -lt $((nap-1)) ] || break
   case "$2" in offline|offline-test) ;; *) power_view || interaction;; esac
   sleep 2
 done
 echo "$n rtc elapsed=$((n-t))"
 reason=unavailable
 guard || exit 1
 [ $((n-t)) -le $((nap+30)) ] || fail rtc-error 'RTC wake timed out'
 case "$2" in
  offline|offline-test)
   while :; do
    rtc_now=$(cat "$r/since_epoch") || fail rtc-error 'cannot read RTC time'
    case "$rtc_now" in ''|*[!0-9]*) fail rtc-error 'invalid RTC time';; esac
    [ "$rtc_now" -lt "$alarm" ] || break
    [ "$(date +%s)" -le $((t+nap+30)) ] || fail rtc-error 'RTC wake timed out'
    offline_power_view
    sleep 1
   done
   clear_alarm || fail rtc-error 'cannot clear RTC alarm'
   offline_rotate
   if [ "$2" = offline-test ]; then
    touch "$lock/sleeping"
    offline_sleep
    reason=standby
    echo "$(date +%s) offline test completed"
    exit 0
   fi
   continue;;
 esac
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
