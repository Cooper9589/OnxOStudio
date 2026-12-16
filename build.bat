@echo off
cd /d "%~dp0"
python -m pip install -q pywebview==6.0 pyinstaller==6.16.0 || (pause & exit /b 1)
python -m PyInstaller --noconfirm --onefile --windowed --name "OnxO Studio" --icon "%~dp0icon.ico" --distpath . --workpath "%TEMP%\onxo" --specpath "%TEMP%\onxo" --add-data "%~dp0index.html;." --add-data "%~dp0studio.js;." --add-data "%~dp0lua_engine.js;." --add-data "%~dp0fengari-web.js;." --add-data "%~dp0three.js;." --add-data "%~dp0character.js;." --add-data "%~dp0logo.png;." --add-data "%~dp0home.js;." --add-data "%~dp0auth.js;." app.py || (echo Build failed. Close OnxO Studio and try again. & pause & exit /b 1)
start "" "OnxO Studio.exe"
