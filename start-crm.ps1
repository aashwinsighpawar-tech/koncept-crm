$nodeLts = Join-Path $env:LOCALAPPDATA "Programs\nodejs-lts\node-v26.14.0-win-x64"
if (Test-Path $nodeLts) {
  $env:PATH = "$nodeLts;$env:PATH"
}
Write-Host "Starting Koncept Philosophy CRM using Node $(node -v)..."
node server/scripts/migrate.js
node server/index.js
