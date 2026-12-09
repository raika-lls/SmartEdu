@echo off
chcp 65001 >nul
title SmartEdu
cd /d "%~dp0SmartEdu" 2>nul
if not exist "server.py" (
  echo.
  echo [ҚАТЕ] SmartEdu\server.py табылмады.
  echo ZIP архивті алдымен толық шығарып алыңыз: оң батырма - "Extract All / Извлечь все",
  echo содан кейін шығарылған папкадағы SmartEdu.cmd файлын ашыңыз.
  echo.
  pause
  exit /b 1
)

set "PYEXE="
set "CODEXPY=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
if exist "%CODEXPY%" set "PYEXE=%CODEXPY%"
if not defined PYEXE (
  py -3 -c "import sys;sys.exit(0 if sys.version_info>=(3,10) else 1)" >nul 2>&1 && set "PYEXE=py -3"
)
if not defined PYEXE (
  python -c "import sys;sys.exit(0 if sys.version_info>=(3,10) else 1)" >nul 2>&1 && set "PYEXE=python"
)
if not defined PYEXE (
  echo.
  echo [ҚАТЕ] Python 3.10 немесе жаңа нұсқасы табылмады.
  echo https://www.python.org/downloads/ сайтынан Python орнатыңыз.
  echo Орнату кезінде "Add python.exe to PATH" белгісін қойыңыз.
  echo.
  start "" "https://www.python.org/downloads/"
  pause
  exit /b 1
)

echo SmartEdu іске қосылып жатыр... Бұл терезені жаппаңыз.
echo Браузерде ашылады: http://127.0.0.1:8764/
echo.
%PYEXE% server.py --browser --open-database
echo.
echo Сервер тоқтады. Қате болса, жоғарыдағы хабарламаны қараңыз.
pause
