# Starts the wazootop web view now and at every Windows login, with no console window.
# Run with -Remove to stop it and undo. Uses a shortcut in your Startup folder, so no administrator rights are needed.
param([switch]$Remove)
$ErrorActionPreference = "Stop"
$shortcutPath = Join-Path ([Environment]::GetFolderPath("Startup")) "wazootop.lnk"

function Stop-Web {
  Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 4747 -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Get-Process -Id $_.OwningProcess } |
    Where-Object { $_.ProcessName -eq "bun" } |
    ForEach-Object {
      Stop-Process -Id $_.Id
      $_.WaitForExit()
    }
}

if ($Remove) {
  Stop-Web
  if (Test-Path $shortcutPath) { Remove-Item $shortcutPath }
  Write-Output "The wazootop web view is stopped and will no longer start at login."
  return
}

$bun = (Get-Command bun.exe).Source
$null = Get-Command claude # wazootop needs it, so fail here if it is missing

$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcutPath)
$shortcut.TargetPath = Join-Path $env:SystemRoot "System32\conhost.exe"
$shortcut.Arguments = "--headless `"$bun`" `"$PSScriptRoot\src\cli.ts`" web"
$shortcut.WorkingDirectory = $PSScriptRoot
$shortcut.Description = "wazootop web view"
$shortcut.Save()

# Opening the shortcut through Explorer starts it the same way a login does.
Stop-Web
Start-Process explorer.exe -ArgumentList "`"$shortcutPath`""
Write-Output "The wazootop web view will start at login. Starting it now at http://127.0.0.1:4747"
