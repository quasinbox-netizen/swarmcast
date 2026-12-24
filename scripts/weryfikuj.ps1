# Checks the project for free: syntax + tests with a fake AI. Usage: .\scripts\weryfikuj.ps1
Set-Location (Join-Path $PSScriptRoot '..')
Get-ChildItem api, lib, eval, scripts, tests -Include *.js, *.mjs -Recurse | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { exit 1 } }
node --test tests/panel.test.mjs
if ($LASTEXITCODE -ne 0) { exit 1 }
node eval/run.mjs
exit $LASTEXITCODE
