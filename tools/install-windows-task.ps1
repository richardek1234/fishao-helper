# Zaregistruje v Plánovači úloh Windows denné sťahovanie cien (tools/daily-market.sh) – každé 3 minúty,
# kým si prihlásený; skript sám spraví prácu len raz za herný deň. Stačí spustiť raz:
#   powershell -ExecutionPolicy Bypass -File tools\install-windows-task.ps1
# Zrušenie:  schtasks /Delete /TN "Fishao Helper - market" /F
$vbs = Join-Path $PSScriptRoot 'daily-market.vbs'
schtasks /Create /F /TN 'Fishao Helper - market' /SC MINUTE /MO 3 /TR "wscript.exe `"$vbs`""
