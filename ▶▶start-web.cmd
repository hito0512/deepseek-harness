@echo off
setlocal
rem ============================================================
rem  DSH Web local launcher (double-click to run)
rem  Command: node --import tsx/esm apps/cli/src/bin.ts web
rem  Requires: Node >= 24.22.3 at "C:\Program Files\nodejs"
rem  Built artifacts must exist (run "pnpm run build:artifacts" once
rem  after pulling code changes).
rem  Optional args are passed through, e.g.:
rem    start-web.cmd --port 3096 --no-open
rem ============================================================

rem -- Prefer system Node (v26) over any other node earlier on PATH
set "PATH=C:\Program Files\nodejs;%PATH%"

cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto :no_node

set "ARGS=%*"
if not "%ARGS%"=="" goto :run

rem -- Default: web on port 3080, fall back to 3081 when 3080 is taken
set "ARGS=web --port 3080"
netstat -ano | find "LISTENING" | find ":3080" >nul 2>nul
if not errorlevel 1 set "ARGS=web --port 3081"

:run
for /f "delims=" %%v in ('node -v') do set "NODE_VER=%%v"
echo [DSH] node %NODE_VER%, args: %ARGS%
echo [DSH] starting web server (Ctrl+C to stop) ...
echo.
node --import tsx/esm apps/cli/src/bin.ts %ARGS%

echo.
echo [DSH] web server exited (code %errorlevel%).
pause
exit /b 0

:no_node
echo [ERROR] node not found. Expected at "C:\Program Files\nodejs".
pause
exit /b 1
