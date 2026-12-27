@echo off
rem ==========================================================================================
rem  Tra cuu quy hoach - CAU NOI LIEN KET KHUNG NHIN VOI AUTOCAD DANG MO
rem  Bam dup tep nay khi AutoCAD dang mo ban ve, roi bam nut "Lien ket AutoCAD" tren trang web.
rem  Cau noi chi chay tren may nay (dia chi 127.0.0.1), chi trao doi voi trang Tra cuu quy hoach:
rem  tam va do rong khung nhin, ten ban ve. Khong doc, khong gui tep nao. Dong cua so la ngat.
rem ==========================================================================================
title Lien ket AutoCAD - Tra cuu quy hoach
set "QH_SELF=%~f0"
powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$s=[IO.File]::ReadAllText($env:QH_SELF); $i=$s.IndexOf('#QH-PS'+'-BEGIN'); Invoke-Expression $s.Substring($i)"
echo.
echo Cau noi da dung. Bam phim bat ky de dong cua so.
pause >nul
exit /b
#QH-PS-BEGIN
# ---- Phan PowerShell (Windows PowerShell 5.1 co san trong Windows 10/11) -----------------
$ErrorActionPreference = 'Stop'
$QH_VER = 1
$QH_PORTS = 37105, 37106, 37107
# chi tra loi trang Tra cuu quy hoach (va ban thu chay tren chinh may nay)
$QH_ALLOW = '^(https://tuongphucthang-hash\.github\.io|http://(localhost|127\.0\.0\.1)(:\d+)?)$'
$QH_INV = [Globalization.CultureInfo]::InvariantCulture
$script:acad = $null; $script:zoomApi = $true; $script:nReq = 0; $script:dwg = ''; $script:state = 'noacad'; $script:lastWeb = 0

# AutoCAD dang chay (lay qua COM, khong mo ban moi)
function Get-Acad {
  if ($script:acad -ne $null) { return $script:acad }
  try { $script:acad = [Runtime.InteropServices.Marshal]::GetActiveObject('AutoCAD.Application') } catch { $script:acad = $null }
  return $script:acad
}
# ma loi COM "AutoCAD dang ban" (dang trong lenh, dang mo hop thoai): thu lai lan sau
function Test-Busy($err) {
  try { $h = $err.Exception.GetBaseException().HResult } catch { return $false }
  return ($h -eq -2147418111) -or ($h -eq -2147417846)
}
# khung nhin hien tai cua ban ve dang mo: tam (toa do WCS), do cao khung nhin, co man hinh ve (diem anh)
function Get-View {
  $a = Get-Acad
  if ($a -eq $null) { return @{ ok = 0; why = 'noacad' } }
  try {
    $d = $a.ActiveDocument
    if ($d -eq $null) { return @{ ok = 0; why = 'nodoc' } }
    $name = [string]$d.Name
    if ([int]$d.GetVariable('TILEMODE') -ne 1) { return @{ ok = 0; why = 'layout'; dwg = $name } }
    $c = $d.GetVariable('VIEWCTR'); $h = [double]$d.GetVariable('VIEWSIZE'); $s = $d.GetVariable('SCREENSIZE')
    $x = [double]$c[0]; $y = [double]$c[1]
    # VIEWCTR tinh theo UCS: doi ve WCS (ban ve de UCS = World thi khong doi gi)
    try { $w = $d.Utility.TranslateCoordinates([double[]]@($x, $y, 0.0), 1, 0, 0); $x = [double]$w[0]; $y = [double]$w[1] } catch { }
    return @{ ok = 1; dwg = $name; x = $x; y = $y; h = $h; sw = [double]$s[0]; sh = [double]$s[1] }
  } catch {
    if (Test-Busy $_) { return @{ ok = 0; why = 'busy' } }
    $script:acad = $null      # AutoCAD da dong hoac chua co ban ve: lan sau tim lai
    return @{ ok = 0; why = 'nodoc' }
  }
}
# dua AutoCAD toi khung nhin: tam (x, y) WCS, do cao h
function Set-View([double]$x, [double]$y, [double]$h) {
  $a = Get-Acad
  if ($a -eq $null) { return @{ ok = 0; why = 'noacad' } }
  try {
    $d = $a.ActiveDocument
    if ([int]$d.GetVariable('TILEMODE') -ne 1) { return @{ ok = 0; why = 'layout' } }
    if ($script:zoomApi) {
      try { $a.ZoomCenter([double[]]@($x, $y, 0.0), $h); return @{ ok = 1 } }
      catch { if (Test-Busy $_) { return @{ ok = 0; why = 'busy' } }; $script:zoomApi = $false }
    }
    # cach du phong: lenh ZOOM trong suot ('), toa do WCS (*)
    $cmd = "'_.ZOOM _C *" + $x.ToString('0.###', $QH_INV) + ',' + $y.ToString('0.###', $QH_INV) + ' ' + $h.ToString('0.###', $QH_INV) + ' '
    $d.SendCommand($cmd)
    return @{ ok = 1; via = 'cmd' }
  } catch {
    if (Test-Busy $_) { return @{ ok = 0; why = 'busy' } }
    $script:acad = $null
    return @{ ok = 0; why = 'nodoc' }
  }
}
# JSON viet tay: so luon dung dau cham thap phan du Windows dat vung nao, chu co dau doi thanh \uXXXX
function ConvertTo-QhJson($h) {
  $parts = @()
  foreach ($k in $h.Keys) {
    $v = $h[$k]
    if ($v -is [string]) {
      $sb = New-Object System.Text.StringBuilder
      foreach ($ch in $v.ToCharArray()) {
        $c = [int]$ch
        if ($c -eq 34 -or $c -eq 92) { [void]$sb.Append('\').Append($ch) }
        elseif ($c -lt 32 -or $c -gt 126) { [void]$sb.Append('\u').Append($c.ToString('x4')) }
        else { [void]$sb.Append($ch) }
      }
      $j = '"' + $sb.ToString() + '"'
    } else { $j = ([double]$v).ToString('R', $QH_INV) }
    $parts += ('"' + $k + '":' + $j)
  }
  return '{' + ($parts -join ',') + '}'
}
function Read-Request($client) {
  $client.NoDelay = $true; $client.SendTimeout = 800
  $st = $client.GetStream(); $buf = New-Object byte[] 4096; $sb = New-Object System.Text.StringBuilder; $t0 = [Environment]::TickCount
  while ($true) {
    if ($st.DataAvailable) {
      $n = $st.Read($buf, 0, $buf.Length); if ($n -le 0) { break }
      [void]$sb.Append([Text.Encoding]::ASCII.GetString($buf, 0, $n))
      if ($sb.ToString().Contains("`r`n`r`n") -or $sb.Length -gt 16000) { break }
    } elseif (([Environment]::TickCount - $t0) -gt 300) { break } else { Start-Sleep -Milliseconds 2 }
  }
  return $sb.ToString()
}
function Send-Response($client, [int]$code, [string]$origin, [string]$body, [bool]$preflight) {
  $names = @{ 200 = 'OK'; 204 = 'No Content'; 400 = 'Bad Request'; 403 = 'Forbidden'; 404 = 'Not Found' }
  $bytes = [Text.Encoding]::UTF8.GetBytes($body)
  $h = "HTTP/1.1 $code " + $names[$code] + "`r`n"
  if ($origin) { $h += "Access-Control-Allow-Origin: $origin`r`nVary: Origin`r`nAccess-Control-Allow-Private-Network: true`r`n" }
  if ($preflight) { $h += "Access-Control-Allow-Methods: GET, OPTIONS`r`nAccess-Control-Allow-Headers: *`r`nAccess-Control-Max-Age: 600`r`n" }
  $h += "Content-Type: application/json; charset=utf-8`r`nCache-Control: no-store`r`nContent-Length: " + $bytes.Length + "`r`nConnection: close`r`n`r`n"
  $hb = [Text.Encoding]::ASCII.GetBytes($h); $st = $client.GetStream()
  $st.Write($hb, 0, $hb.Length); if ($bytes.Length -gt 0) { $st.Write($bytes, 0, $bytes.Length) }; $st.Flush()
}
function Get-Num([string]$query, [string]$key) {
  foreach ($kv in $query.Split('&')) { $p = $kv.Split('='); if ($p.Length -eq 2 -and $p[0] -eq $key) { $v = 0.0; if ([double]::TryParse($p[1], [Globalization.NumberStyles]::Float, $QH_INV, [ref]$v)) { return $v } } }
  return [double]::NaN
}
function Invoke-Request($client) {
  $req = Read-Request $client
  if (-not $req) { return }
  $line = ($req -split "`r`n")[0]; $parts = $line.Split(' ')
  if ($parts.Length -lt 2) { Send-Response $client 400 '' '{}' $false; return }
  $method = $parts[0]; $target = $parts[1]; $origin = ''
  foreach ($hl in ($req -split "`r`n")) { if ($hl -match '^[Oo]rigin:\s*(\S+)') { $origin = $Matches[1] } }
  if ($origin -notmatch $QH_ALLOW) { Send-Response $client 403 '' '{"ok":0,"why":"origin"}' $false; return }
  if ($method -eq 'OPTIONS') { Send-Response $client 204 $origin '' $true; return }
  $path = $target; $query = ''; $q = $target.IndexOf('?'); if ($q -ge 0) { $path = $target.Substring(0, $q); $query = $target.Substring($q + 1) }
  $script:nReq++; $script:lastWeb = [Environment]::TickCount
  if ($path -eq '/v') {
    $r = Get-View; $r.ver = $QH_VER
    $script:state = if ($r.ok -eq 1) { 'ok' } else { $r.why }; if ($r.dwg) { $script:dwg = $r.dwg }
    Send-Response $client 200 $origin (ConvertTo-QhJson $r) $false
  } elseif ($path -eq '/z') {
    $x = Get-Num $query 'x'; $y = Get-Num $query 'y'; $h = Get-Num $query 'h'
    if ([double]::IsNaN($x) -or [double]::IsNaN($y) -or [double]::IsNaN($h) -or $h -le 0.01 -or $h -gt 1e7 -or [Math]::Abs($x) -gt 1e8 -or [Math]::Abs($y) -gt 1e8) { Send-Response $client 400 $origin '{"ok":0,"why":"arg"}' $false; return }
    $r = Set-View $x $y $h
    Send-Response $client 200 $origin (ConvertTo-QhJson $r) $false
  } else { Send-Response $client 404 $origin '{"ok":0,"why":"path"}' $false }
}

$listener = $null; $port = 0
foreach ($p in $QH_PORTS) {
  try { $l = New-Object System.Net.Sockets.TcpListener -ArgumentList ([System.Net.IPAddress]::Loopback), $p; $l.Start(); $listener = $l; $port = $p; break } catch { }
}
Write-Host ''
Write-Host '  LIEN KET AUTOCAD - TRA CUU QUY HOACH' -ForegroundColor Cyan
Write-Host ''
if ($listener -eq $null) {
  Write-Host '  Khong mo duoc cong 37105-37107 tren may nay (co the cau noi da chay o cua so khac).' -ForegroundColor Yellow
  return
}
Write-Host "  Cau noi dang chay (cong $port, chi tren may nay)."
Write-Host '  1. Mo ban ve trong AutoCAD, de o tab Model.'
Write-Host '  2. Tren trang Tra cuu quy hoach bam nut "Lien ket AutoCAD" (o cot nut ben phai).'
Write-Host '     Trinh duyet hoi quyen ket noi voi ung dung tren may nay thi chon Cho phep.'
Write-Host '  De nguyen cua so nay (dung bam chuot vao trong cua so; neu lo bam thi nhan Esc).'
Write-Host '  Dong cua so la ngat lien ket.'
Write-Host ''
$tShow = 0
try {
  while ($true) {
    if ($listener.Pending()) {
      $client = $listener.AcceptTcpClient()
      try { Invoke-Request $client } catch { } finally { $client.Close() }
    } else { Start-Sleep -Milliseconds 10 }
    $now = [Environment]::TickCount
    if (($now - $tShow) -gt 1500 -or ($now -lt $tShow)) {
      $tShow = $now
      $web = if ($script:nReq -gt 0 -and ($now - $script:lastWeb) -lt 4000) { 'trang web: DANG LIEN KET' } else { 'trang web: chua ket noi' }
      $cad = switch ($script:state) { 'ok' { 'AutoCAD: ' + $script:dwg } 'layout' { 'AutoCAD: dang o Layout (chuyen ve tab Model)' } 'busy' { 'AutoCAD: dang ban' } 'nodoc' { 'AutoCAD: chua mo ban ve' } default { if ($script:nReq -gt 0) { 'AutoCAD: chua thay AutoCAD dang chay' } else { 'AutoCAD: (cho trang web ket noi)' } } }
      $text = '  ' + (Get-Date).ToString('HH:mm:ss') + '  ' + $web + '  |  ' + $cad
      # mot dong trang thai, viet de len chinh no: khong dai hon be rong cua so (qua dai se tran thanh nhieu dong)
      $wd = 100; try { $ww = [Console]::WindowWidth; if ($ww -gt 20) { $wd = $ww - 1 } } catch { }
      if ($text.Length -gt $wd) { $text = $text.Substring(0, $wd) }
      Write-Host -NoNewline ("`r" + $text.PadRight($wd))
    }
  }
} finally { try { $listener.Stop() } catch { } }
