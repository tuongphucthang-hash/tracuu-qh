@echo off
rem Them / thay lop CAD cho trang Tra cuu quy hoach. Keo tha tep .dwg/.dxf vao tep nay (hoac bam dup roi keo tha sau).
chcp 65001 >nul
set PYTHONUTF8=1
set PYTHONIOENCODING=utf-8
set "REPO=%USERPROFILE%\tracuu-qh"

where git >nul 2>nul || (echo [!] Chua cai Git. Tai tai: https://git-scm.com/download/win  ^(cai mac dinh, Next het^) & pause & exit /b 1)
where node >nul 2>nul || (echo [!] Chua cai Node.js. Tai ban LTS tai: https://nodejs.org & pause & exit /b 1)
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY (python -c "import sys" >nul 2>nul && set "PY=python")
if not defined PY (echo [!] Chua cai Python. Tai tai: https://www.python.org/downloads/  ^(nho tick "Add python.exe to PATH"^) & pause & exit /b 1)

if not exist "%REPO%\tools\qh.py" (
  echo Lan dau: dang tai cong cu ve may ^(khoang 400 MB, chi lam mot lan^)...
  git clone --depth 1 https://github.com/tuongphucthang-hash/tracuu-qh "%REPO%" || (pause & exit /b 1)
  %PY% "%REPO%\tools\qh.py" setup || (echo [!] Cai dat chua xong, chay lai tep nay. & pause & exit /b 1)
)
if not exist "%REPO%\tools\node\node_modules\@mlightcad" (
  %PY% "%REPO%\tools\qh.py" setup || (pause & exit /b 1)
)

%PY% "%REPO%\tools\them_lop.py" %*
echo.
pause
