param([int]$Port=18951)
$repoRoot=Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $repoRoot
Write-Output "Local experimental prototype: http://127.0.0.1:$Port/"
Write-Output 'Stop with Ctrl+C. This command does not publish or change main.'
python -m http.server $Port --bind 127.0.0.1 --directory web
