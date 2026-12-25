# Gives this server a secure internet address through Cloudflare Tunnel. No router settings are needed.
$ErrorActionPreference = 'Stop'
$tool = Join-Path $PSScriptRoot 'cloudflared.exe'
if (-not (Test-Path $tool)) {
  Write-Host 'Downloading the tunnel program from Cloudflare...'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile $tool
  $signed = Get-AuthenticodeSignature $tool
  if ($signed.Status -ne 'Valid' -or $signed.SignerCertificate.Subject -notmatch 'Cloudflare') { Remove-Item $tool; throw 'The download is not signed by Cloudflare, so it was removed.' }
}
Write-Host ''
Write-Host 'For a permanent address, paste the tunnel token from your Cloudflare account.'
Write-Host 'To try it now with a temporary address, press Enter.'
$token = (Read-Host 'Token').Trim()
if ($token) {
  Start-Process -FilePath $tool -ArgumentList @('service', 'install', $token) -Verb RunAs -Wait
  Write-Host 'Done. The tunnel now starts with Windows. Open the address you chose in Cloudflare.'
} else {
  Write-Host 'Your address appears below and ends with trycloudflare.com. It works until you close this window, and changes every time.'
  & $tool tunnel --url http://localhost:8420
}
