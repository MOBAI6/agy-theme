#!/bin/bash
# 为 Antigravity 2.33+ / 2.35+ 创建 macOS 静默 CDP 启动跳板
# 特点：
# 1. 自动继承官方原版高清图标
# 2. LSUIElement=true，点击后 0.05s 自退出，Dock 栏绝不残留双图标
# 3. 检测到当前运行实例丢失 DevToolsActivePort（如自动更新后）会自动优雅重启恢复

set -euo pipefail

OFFICIAL_APP="/Applications/Antigravity.app"
LAUNCHER_APP="$HOME/Applications/Antigravity.app"

if [ ! -d "$OFFICIAL_APP" ]; then
  echo "[Error] 未找到官方客户端: $OFFICIAL_APP"
  exit 1
fi

mkdir -p "$LAUNCHER_APP/Contents/MacOS" "$LAUNCHER_APP/Contents/Resources"

if [ -f "$OFFICIAL_APP/Contents/Resources/icon.icns" ]; then
  cp "$OFFICIAL_APP/Contents/Resources/icon.icns" "$LAUNCHER_APP/Contents/Resources/icon.icns"
fi

cat > "$LAUNCHER_APP/Contents/Info.plist" << 'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleName</key>
    <string>Antigravity</string>
    <key>CFBundleDisplayName</key>
    <string>Antigravity</string>
    <key>CFBundleIdentifier</key>
    <string>com.antigravity.cdp.launcher</string>
    <key>CFBundleVersion</key>
    <string>1.0.0</string>
    <key>CFBundleShortVersionString</key>
    <string>1.0.0</string>
    <key>CFBundleExecutable</key>
    <string>launcher</string>
    <key>CFBundleIconFile</key>
    <string>icon.icns</string>
    <key>LSUIElement</key>
    <true/>
    <key>NSHighResolutionCapable</key>
    <true/>
</dict>
</plist>
EOF

cat > "$LAUNCHER_APP/Contents/MacOS/launcher" << 'EOF'
#!/bin/bash
APP_PATH="/Applications/Antigravity.app"
PORT_FILE="$HOME/Library/Application Support/Antigravity/DevToolsActivePort"

find_main_pid() {
    ps -eo pid=,args= | awk '/\/Applications\/Antigravity\.app\/Contents\/MacOS\/Antigravity/ && !/\.agy-profiles/ && !/user-data-dir=/ && !/awk/ {print $1; exit}'
}

MAIN_PID=$(find_main_pid)

if [ -n "$MAIN_PID" ]; then
    if [ -f "$PORT_FILE" ]; then
        /usr/bin/open -a "$APP_PATH"
        exit 0
    fi
    /usr/bin/osascript -e 'display notification "检测到未开启调试端口，正在优雅重启以恢复状态栏与主题..." with title "Antigravity"' >/dev/null 2>&1 || true
    kill -TERM "$MAIN_PID" >/dev/null 2>&1 || /usr/bin/osascript -e 'quit app "Antigravity"' >/dev/null 2>&1 || true
    for i in {1..50}; do
        if [ -z "$(find_main_pid)" ]; then
            break
        fi
        sleep 0.1
    done
fi

/usr/bin/open -a "$APP_PATH" --args --remote-debugging-port=0 "$@"
exit 0
EOF

chmod +x "$LAUNCHER_APP/Contents/MacOS/launcher"
codesign --force --deep --sign - "$LAUNCHER_APP"

echo "[OK] 已生成静默 CDP 启动跳板: $LAUNCHER_APP"
echo "提示：可将 $LAUNCHER_APP 拖入 Dock 栏替换原有图标；命令行也可使用: open -a \"$LAUNCHER_APP\""
