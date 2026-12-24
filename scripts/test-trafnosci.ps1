# Paid accuracy test. Asks for the API key with hidden input and keeps it only in this process; nothing is saved to disk.
# First one question (about 0.12 USD), then all 22 (about 2.70 USD, stops at 9 USD).
Set-Location (Join-Path $PSScriptRoot '..')
$secure = Read-Host 'Wklej klucz API (nie bedzie widoczny) i nacisnij Enter' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $env:ANTHROPIC_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr).Trim()
    $env:ANTHROPIC_BASE_URL = 'https://api.anthropic.com'
    if (-not $env:ANTHROPIC_API_KEY) { Write-Host 'Brak klucza. Nic nie wyslano.'; exit 1 }
    Write-Host "`n1/2 Proba na jednym pytaniu"
    node eval/run.mjs --yes --only cows --max-usd 1
    if ($LASTEXITCODE -ne 0) { Write-Host "`nProba sie nie udala, wiec pelny test nie ruszyl."; exit 1 }
    Write-Host "`n2/2 Pelny test, moze potrwac"
    node eval/run.mjs --yes --max-usd 9
    Write-Host "`nKoniec. Wroc do Claude i napisz: gotowe"
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    $env:ANTHROPIC_API_KEY = $null
}
