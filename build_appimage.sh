#!/usr/bin/env bash
# สร้าง AppImage (Qt) — รันได้บน Arch / Ubuntu x86_64
set -euo pipefail
cd "$(dirname "$0")"

FILES=(index.html studio.js lua_engine.js fengari-web.js three.js character.js logo.png home.js auth.js)
for f in app.py "${FILES[@]}"; do
  [ -f "$f" ] || { echo "ไม่พบไฟล์ $f"; exit 1; }
done

python3 -m venv .venv-linux
.venv-linux/bin/pip install -q pywebview==6.0 pyinstaller==6.16.0 qtpy PyQt6 PyQt6-WebEngine

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
APPDIR="$TMP/AppDir"

DATA=()
for f in "${FILES[@]}"; do DATA+=(--add-data "$PWD/$f:."); done

.venv-linux/bin/pyinstaller --noconfirm --onedir --windowed --name onxo-studio \
  --distpath "$TMP/dist" --workpath "$TMP/work" --specpath "$TMP" \
  --hidden-import webview.platforms.qt --exclude-module gi \
  "${DATA[@]}" "$PWD/app.py"

mkdir -p "$APPDIR/usr" dist
cp -a "$TMP/dist/onxo-studio" "$APPDIR/usr/app"
cp logo.png "$APPDIR/onxo-studio.png"

cat > "$APPDIR/onxo-studio.desktop" <<'D'
[Desktop Entry]
Type=Application
Name=OnxO Studio
Exec=onxo-studio
Icon=onxo-studio
Categories=Development;
Terminal=false
D

cat > "$APPDIR/AppRun" <<'R'
#!/usr/bin/env bash
HERE="$(dirname "$(readlink -f "$0")")"
export PYWEBVIEW_GUI=qt
export QTWEBENGINE_CHROMIUM_FLAGS="--ignore-gpu-blocklist ${QTWEBENGINE_CHROMIUM_FLAGS:-}"
# ให้ Python หา certificate ของระบบเจอ (แต่ละ distro เก็บคนละที่)
for c in /etc/ssl/certs/ca-certificates.crt /etc/pki/tls/certs/ca-bundle.crt /etc/ssl/cert.pem; do
  [ -f "$c" ] && { export SSL_CERT_FILE="${SSL_CERT_FILE:-$c}"; break; }
done
[ "$(id -u)" = 0 ] && export QTWEBENGINE_DISABLE_SANDBOX=1
exec "$HERE/usr/app/onxo-studio" "$@"
R
chmod +x "$APPDIR/AppRun"

TOOL="$(command -v appimagetool || true)"
if [ -z "$TOOL" ]; then
  TOOL="$TMP/appimagetool"
  curl -fsSL -o "$TOOL" https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage
  chmod +x "$TOOL"
fi
APPIMAGE_EXTRACT_AND_RUN=1 ARCH=x86_64 "$TOOL" "$APPDIR" dist/OnxO_Studio-x86_64.AppImage
echo "เสร็จแล้ว: dist/OnxO_Studio-x86_64.AppImage"
