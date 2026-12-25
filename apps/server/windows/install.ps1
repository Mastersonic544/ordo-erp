# Installs ORDO Server for this Windows user. Running it again updates the app and keeps all data.
$ErrorActionPreference = 'Stop'
$from = $PSScriptRoot
$to = Join-Path $env:LOCALAPPDATA 'ORDO Server'
$node = Join-Path $to 'node.exe'
Write-Host 'Installing ORDO Server...'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -eq $node } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Milliseconds 700
New-Item -ItemType Directory -Force -Path $to | Out-Null
if (Test-Path (Join-Path $to 'web')) { Remove-Item -Recurse -Force (Join-Path $to 'web') }
# The data folder is never part of the download, so it is never touched here.
Copy-Item -Path (Join-Path $from '*') -Destination $to -Recurse -Force
Get-ChildItem -Path $to -Recurse -File -Exclude '*.db*' | Unblock-File

$shell = New-Object -ComObject WScript.Shell
function New-Shortcut($path, $target, $arguments, $style) {
  $link = $shell.CreateShortcut($path)
  $link.TargetPath = $target
  $link.Arguments = $arguments
  $link.WorkingDirectory = $to
  $link.WindowStyle = $style
  $link.IconLocation = (Join-Path $to 'ordo.ico')
  $link.Save()
}
$start = Join-Path $to 'Start ORDO Server.cmd'
$desktop = [Environment]::GetFolderPath('Desktop')
New-Shortcut (Join-Path $desktop 'ORDO Server.lnk') $start '' 1
New-Shortcut (Join-Path $desktop 'ORDO.lnk') "$env:WINDIR\explorer.exe" 'http://localhost:8420' 1
# Starts by itself when this user signs in to Windows.
New-Shortcut (Join-Path ([Environment]::GetFolderPath('Startup')) 'ORDO Server.lnk') $start '' 7

Write-Host ''
Write-Host 'Windows will now ask to let the other devices in the shop reach this computer. Choose Yes.'
$rule = 'advfirewall firewall delete rule name="ORDO Server" & netsh advfirewall firewall add rule name="ORDO Server" dir=in action=allow protocol=TCP localport=8420 profile=private,domain program="' + $node + '"'
try { Start-Process -FilePath 'cmd.exe' -ArgumentList ('/c netsh ' + $rule) -Verb RunAs -WindowStyle Hidden -Wait }
catch { Write-Host 'Skipped. ORDO will work on this computer only. Run the installer again to change that.' }

Start-Process -FilePath $start -WorkingDirectory $to
Write-Host ''
Write-Host 'Installed. ORDO Server is starting in its own window, and the setup page opens in your browser.'
Start-Sleep -Seconds 4
