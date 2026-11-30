#!/bin/sh
# Adds the unpacked Linux build (the folder this script is in) to the desktop's app list, so it shows in the launcher and the dock.
# The window class is the executable name, uns-as-code-explorer.
# The OS sandbox (security audit 0.2.14, finding 12): Chromium's sandbox helper chrome-sandbox must belong to root and carry the setuid
# bit (mode 4755) — an unpacked folder cannot ship it so. The script asks ONCE for sudo to set it; then the app starts WITH the sandbox.
# Declined or failed (or a nosuid mount, or no helper): the entry keeps --no-sandbox, and the script says so and how to fix it later.
set -e
here=$(cd "$(dirname "$0")" && pwd)
apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
sandbox="$here/chrome-sandbox"

# what Chromium's setuid sandbox wants: owner root, mode 4755
sandbox_ready() { [ "$(stat -c '%u %a' "$sandbox" 2>/dev/null)" = "0 4755" ]; }
# a file system mounted nosuid ignores the setuid bit
on_nosuid() { command -v findmnt >/dev/null 2>&1 && findmnt -n -o OPTIONS --target "$here" 2>/dev/null | tr ',' '\n' | grep -qx nosuid; }

flags=' --no-sandbox'
why=''
if [ ! -e "$sandbox" ]; then
  why="there is no chrome-sandbox next to the app ($here)"
elif sandbox_ready; then
  flags=''
elif on_nosuid; then
  why="$here lies on a file system mounted nosuid, where the setuid bit of chrome-sandbox has no effect"
else
  echo "The app runs with the OS sandbox when its helper chrome-sandbox belongs to root with the setuid bit (mode 4755)."
  echo "sudo asks once for your password to set that (Ctrl+C or no password: the app runs without the OS sandbox)."
  if [ "$(id -u)" = 0 ]; then
    chown root:root "$sandbox" && chmod 4755 "$sandbox" || true
  else
    sudo -- sh -c 'chown root:root "$1" && chmod 4755 "$1"' sh "$sandbox" || true
  fi
  if sandbox_ready; then
    flags=''
    echo "chrome-sandbox: root, mode 4755 — the app starts with the OS sandbox."
  else
    why="chrome-sandbox could not be made root-owned with mode 4755 (sudo declined or failed)"
  fi
fi

mkdir -p "$apps"
cat > "$apps/uns-as-code-explorer.desktop" <<ENTRY
[Desktop Entry]
Type=Application
Name=UNS-as-Code Explorer
Comment=Read-only explorer for a UNS on NATS, MQTT or Kafka
Exec="$here/uns-as-code-explorer"$flags %U
Icon=$here/icon.png
Terminal=false
Categories=Development;
StartupWMClass=uns-as-code-explorer
ENTRY
command -v update-desktop-database >/dev/null && update-desktop-database "$apps" || true
echo "added $apps/uns-as-code-explorer.desktop"
if [ -n "$flags" ]; then
  echo "WARNING: $why." >&2
  echo "WARNING: the app starts with --no-sandbox — its page runs without the OS sandbox. To turn the sandbox on later:" >&2
  echo "  sudo chown root:root '$sandbox' && sudo chmod 4755 '$sandbox' && sh '$here/install-desktop-entry.sh'" >&2
fi
