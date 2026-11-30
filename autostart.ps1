# Starts the dashboard now and at every Windows login, with no console window.
# Run with -Remove to stop it and undo. Uses a shortcut in your Startup folder, so no administrator rights are needed.
param([switch]$Remove)
$ErrorActionPreference = "Stop"
$shortcutPath = Join-Path ([Environment]::GetFolderPath("Startup")) "Claude dashboard.lnk"

function Stop-Dashboard {
  Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 4747 -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Get-Process -Id $_.OwningProcess } |
    Where-Object { $_.ProcessName -eq "bun" } |
    ForEach-Object {
      Stop-Process -Id $_.Id
      $_.WaitForExit()
    }
}

if ($Remove) {
  Stop-Dashboard
  if (Test-Path $shortcutPath) { Remove-Item $shortcutPath }
  Write-Output "The dashboard is stopped and will no longer start at login."
  return
}

$bun = (Get-Command bun.exe).Source
$null = Get-Command claude # the server needs it, so fail here if it is missing

$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcutPath)
$shortcut.TargetPath = Join-Path $env:SystemRoot "System32\conhost.exe"
$shortcut.Arguments = "--headless `"$bun`" `"$PSScriptRoot\server.ts`""
$shortcut.WorkingDirectory = $PSScriptRoot
$shortcut.Description = "Local Claude Code sessions dashboard"
$shortcut.Save()

# Opening the shortcut through Explorer starts the server the same way a login does.
Stop-Dashboard
Start-Process explorer.exe -ArgumentList "`"$shortcutPath`""
Write-Output "The dashboard will start at login. Starting it now at http://127.0.0.1:4747"
