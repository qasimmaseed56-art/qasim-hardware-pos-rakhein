# Tries MeezanPOS-Setup.exe the way the shop will use it (run by .github/workflows/windows.yml, on a throwaway Windows only).
$ErrorActionPreference = "Stop"
$home2 = "C:\MeezanPOS"; $old = "C:\old shop"
if (!$env:CI) { throw "Only for the automatic check: it installs and removes C:\MeezanPOS." }

function Need($ok, $what) { if (!$ok) { throw "FAILED: $what" }; Write-Host "ok  $what" }
function Setup($params) { (Start-Process dist\MeezanPOS-Setup.exe -ArgumentList $params -Wait -PassThru).ExitCode }
function Answers { try { (Invoke-RestMethod http://localhost:3000/api/health -TimeoutSec 3).app -eq "meezan-pos" } catch { $false } }
function WaitFor($want, $seconds) { for ($i = 0; $i -lt $seconds; $i++) { if ((Answers) -eq $want) { return $true }; Start-Sleep 1 }; $false }
function Windows { @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*--app=http://localhost:3000*" -and $_.CommandLine -notlike "*--type=*" }) }
function Shops($file) { node --no-warnings -e "const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.argv[1],{readOnly:true});console.log(d.prepare('SELECT count(*) c FROM products').get().c)" $file }

# An old folder with data, as START.bat leaves it: the software makes it by itself at its first start.
New-Item -ItemType Directory "$old\data" | Out-Null
$env:DATABASE_FILE = "$old\data\shop.db"; $env:PORT = "3000"
$p = Start-Process dist\files\node\MeezanServer.exe -ArgumentList "--no-warnings", "dist\files\app\server.js" -PassThru -WindowStyle Hidden
Need (WaitFor $true 60) "the packed software starts by itself"
Invoke-WebRequest http://localhost:3000/login -UseBasicParsing | Out-Null
Stop-Process -Id $p.Id -Force; $p.WaitForExit()
Remove-Item Env:DATABASE_FILE, Env:PORT
$count = Shops "$old\data\shop.db"
Need ([int]$count -gt 0) "the old folder has $count products"

Need ((Setup "/VERYSILENT /SUPPRESSMSGBOXES /OLD=`"$old`"") -eq 0) "installs without questions"
Need (Test-Path "$home2\MeezanPOS.exe") "the program is there"
Need ((Shops "$home2\data\shop.db") -eq $count) "the old data came along"
Need (Test-Path "$old\data\shop.db") "the old folder is still whole"
Need (Test-Path "$old\data\MOVED.txt") "the old folder says that its data moved"
Need (Test-Path "$([Environment]::GetFolderPath('Desktop'))\Meezan POS.lnk") "icon on the desktop"

$app = Start-Process "$home2\MeezanPOS.exe" -PassThru
Need (WaitFor $true 60) "opens"
Start-Sleep 8
Need ((Windows).Count -ge 1) "has a window of its own"
Need ((Windows)[0].CommandLine -like "*--kiosk-printing*") "prints without asking"
Start-Process "$home2\MeezanPOS.exe"; Start-Sleep 6
Need (Answers) "a second click on the icon does no harm"
Need ((Get-Process MeezanServer).Count -eq 1) "still running only once"

# The person closes the windows (the second click opened a second one). Never by force: if Edge stayed on in the
# background after its last window, the software would not know that it was closed.
for ($i = 0; $i -lt 10 -and (Windows).Count; $i++) {
  foreach ($w in Windows) { $q = Get-Process -Id $w.ProcessId -ErrorAction SilentlyContinue; if ($q) { Write-Host "    closing '$($q.MainWindowTitle)': $($q.CloseMainWindow())" } }
  Start-Sleep 2
}
Need ((Windows).Count -eq 0) "the window closes"
Need (WaitFor $false 20) "stops when the window is closed"
Need (@(Get-ChildItem "$home2\backups" -Filter "shop-quick-*.db" -Recurse).Count -ge 1) "made a last copy"
Need ($app.WaitForExit(10000)) "nothing keeps running"
Need ($app.ExitCode -eq 0) "ended as usual"

# An update while the software is open.
Start-Process "$home2\MeezanPOS.exe"
Need (WaitFor $true 60) "opens again"
Need ((Setup "/VERYSILENT /SUPPRESSMSGBOXES") -eq 0) "updates while it is open"
Need ((Shops "$home2\data\shop.db") -eq $count) "the update kept the data"
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*$home2\window*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Process "$home2\MeezanPOS.exe"
Need (WaitFor $true 60) "opens after the update"

Start-Process (Get-ChildItem "$home2\unins*.exe")[0].FullName -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES" -Wait
Start-Sleep 5
Need (!(Test-Path "$home2\app\server.js")) "removing it takes the program away"
Need ((Shops "$home2\data\shop.db") -eq $count) "but never the data"
Write-Host "All good."
