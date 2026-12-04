$ErrorActionPreference = "Stop"

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  DOT MIND - Windows Local Installer" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error "Node.js 22.5+ (with built-in node:sqlite) is required. Download from https://nodejs.org"
  exit 1
}

$nodeMajor = [int](node -p "process.versions.node.split('.')[0]")
if ($nodeMajor -lt 22) {
  Write-Error "Detected Node.js $(node -v). DOT MIND requires Node.js 22 or newer."
  exit 1
}

$AppDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$DefaultMother = Join-Path $env:USERPROFILE "DotMindVaults"

$MotherDir = $DefaultMother
try {
  Add-Type -AssemblyName System.Windows.Forms
  $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
  $dialog.Description = "Choose the DOT MIND mother storage folder for all vaults"
  $dialog.SelectedPath = $DefaultMother
  $dialog.ShowNewFolderButton = $true
  if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK -and $dialog.SelectedPath) {
    $MotherDir = $dialog.SelectedPath
  }
} catch {
  $typed = Read-Host "Choose mother storage directory [$DefaultMother]"
  if ($typed -and $typed.Trim().Length -gt 0) {
    $MotherDir = $typed.Trim()
  }
}

New-Item -ItemType Directory -Force -Path $MotherDir | Out-Null

$DataDir = Join-Path $env:LOCALAPPDATA "DotMind"
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

$cfg = @{
  motherDir = $MotherDir
  setupCompleted = $true
  updatedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
} | ConvertTo-Json -Depth 4
Set-Content -Path (Join-Path $DataDir "storage-config.json") -Value $cfg -Encoding UTF8

Write-Host ""
Write-Host "Installing dependencies and building DOT MIND..." -ForegroundColor Yellow
Push-Location $AppDir
npm install
npm run build
Pop-Location

$LauncherCmd = Join-Path $DataDir "start-dotmind.cmd"
@"
@echo off
set NODE_ENV=production
set DOTMIND_DESKTOP=1
set DOTMIND_DATA_DIR=$DataDir
set DOTMIND_CONFIG_DIR=$DataDir
cd /d "$AppDir"
start "" "http://localhost:3000"
npm run start
"@ | Set-Content -Path $LauncherCmd -Encoding ASCII

$WshShell = New-Object -ComObject WScript.Shell
$DesktopShortcut = Join-Path ([Environment]::GetFolderPath("Desktop")) "DOT MIND.lnk"
$Shortcut = $WshShell.CreateShortcut($DesktopShortcut)
$Shortcut.TargetPath = $LauncherCmd
$Shortcut.WorkingDirectory = $AppDir
$Shortcut.Description = "Launch DOT MIND Knowledge OS"
$Shortcut.Save()

Write-Host ""
Write-Host "DOT MIND installed successfully!" -ForegroundColor Green
Write-Host "  Mother Vault Folder : $MotherDir"
Write-Host "  Database Directory  : $DataDir"
Write-Host "  Desktop Shortcut    : $DesktopShortcut"
