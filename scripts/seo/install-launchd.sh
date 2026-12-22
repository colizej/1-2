#!/bin/sh
# Поставить (или переставить) еженедельный замер в launchd: понедельник, 10:15.
#   sh scripts/seo/install-launchd.sh            # поставить и загрузить
#   sh scripts/seo/install-launchd.sh --run      # то же и сразу прогнать один раз
#   sh scripts/seo/install-launchd.sh --remove   # снять
# Лог: ~/Library/Logs/odin-dva-analytics.log
set -e
LABEL=ru.odin-dva.analytics
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/odin-dva-analytics.log"
DOMAIN="gui/$(id -u)"

launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
if [ "$1" = "--remove" ]; then
  rm -f "$PLIST"
  echo "снято: $LABEL"
  exit 0
fi

# Под launchd PATH короткий, и python3 — это /usr/bin/python3 без библиотек Google.
# Берём тот python3, что виден сейчас в терминале, и ставим его каталог первым.
PYDIR="$(dirname "$(command -v python3)")"
"$PYDIR/python3" -c 'import google.analytics.data_v1beta, googleapiclient' 2>/dev/null \
  || { echo "в $PYDIR/python3 нет библиотек: pip install -r requirements-seo.txt"; exit 1; }

mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>WorkingDirectory</key><string>$REPO</string>
  <key>ProgramArguments</key><array>
    <string>/bin/sh</string>
    <string>$REPO/scripts/seo/weekly.sh</string>
  </array>
  <key>StartCalendarInterval</key><dict>
    <key>Weekday</key><integer>1</integer><key>Hour</key><integer>10</integer><key>Minute</key><integer>15</integer>
  </dict>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>$PYDIR:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>PYTHONUNBUFFERED</key><string>1</string>
  </dict>
  <key>LowPriorityIO</key><true/>
  <key>Nice</key><integer>10</integer>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
PLIST
plutil -lint "$PLIST" >/dev/null
launchctl bootstrap "$DOMAIN" "$PLIST"
echo "поставлено: $LABEL → $PLIST (python: $PYDIR/python3)"
if [ "$1" = "--run" ]; then
  launchctl kickstart "$DOMAIN/$LABEL"
  echo "запущено, лог: $LOG"
fi
