@echo off
rem Ticket Macro installer. Downloads setup.ps1 from the server and runs it (no admin needed).
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol='Tls12'; $f=Join-Path $env:TEMP 'ticketmacro-setup.ps1'; try { Invoke-WebRequest -UseBasicParsing 'https://ticket-macro.tpgks2020.workers.dev/setup.ps1' -OutFile $f } catch { Write-Host ('  Download failed: ' + $_.Exception.Message) -ForegroundColor Red; Read-Host '  Press Enter to close'; exit 1 }; & $f" & exit /b
