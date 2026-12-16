# Renames C:\Users\admin\Desktop\Prisma to C:\Users\admin\Desktop\Sanket and repairs
# everything that has the old absolute path baked in.
#
# Windows refuses to rename a folder that any program has open, so first close every
# Claude / Codex session, editor (Cursor, VS Code) and terminal that is inside the folder.
# Then, from a PowerShell window that is NOT inside the folder, run:
#
#   powershell -ExecutionPolicy Bypass -File "C:\Users\admin\Desktop\Prisma\rename-to-sanket.ps1"
#
# Safe to run again if it stops part-way. -DryRun only reports what it would change.
param([switch]$DryRun)

$ErrorActionPreference = 'Stop'
$desk = 'C:\Users\admin\Desktop'
$old  = Join-Path $desk 'Prisma'
$new  = Join-Path $desk 'Sanket'
Set-Location $desk
[Environment]::CurrentDirectory = $desk

function Step($msg) { Write-Host "`n== $msg" -ForegroundColor Cyan }

# ---------------------------------------------------------------- 1. rename
$running = @()
if (Test-Path -LiteralPath $old) {
    if (Test-Path -LiteralPath $new) { throw "Both $old and $new exist. Nothing changed." }
    Step 'Stopping Docker containers (postgres bind-mounts backend\sql from this folder)'
    $running = @(docker compose --project-directory $old ps --services --status running)
    if ($DryRun) {
        Write-Host "Would stop: $($running -join ', ')"
        Write-Host "Would rename $old -> $new"
        $root = $old
    } else {
        if ($running.Count) { docker compose --project-directory $old stop | Out-Host }
        Step "Renaming $old -> $new"
        try {
            Rename-Item -LiteralPath $old -NewName 'Sanket'
        } catch {
            Write-Host "Rename failed: the folder is still open somewhere. $($_.Exception.Message)" -ForegroundColor Red
            Write-Host 'Close every program using it and run this script again. Restarting containers.'
            if ($running.Count) { docker compose --project-directory $old start @running | Out-Host }
            exit 1
        }
        $root = $new
    }
} elseif (Test-Path -LiteralPath $new) {
    Write-Host "$old is already renamed; running the repairs only."
    $root = $new
    $running = @('postgres', 'redis')
} else {
    throw "Neither $old nor $new exists."
}

# ---------------------------------------------------------------- 2. git worktree links
Step 'Repairing git worktree links'
$worktrees = @(Get-ChildItem -LiteralPath (Join-Path $root '.claude\worktrees') -Directory -ErrorAction SilentlyContinue)
foreach ($wt in $worktrees) {
    if ($DryRun) { Write-Host "Would run: git worktree repair $($wt.FullName -replace '\\Prisma\\', '\Sanket\')" }
    else { git -C $root worktree repair $wt.FullName | Out-Host }
}

# ---------------------------------------------------------------- 3. Python environments
# Launchers (pytest.exe, uvicorn.exe, alembic.exe ...), activate scripts, .pth files and
# direct_url.json embed the absolute path. "Prisma" and "Sanket" are both 6 letters, so a
# byte-for-byte swap keeps every length and offset inside the launchers valid.
Step 'Patching Python environment paths'
$venvs = 'backend\.venv', 'backend\.ci_venv', 'backend\test_venv', 'backend\ml\.venv', 'backend\ml\venv'
$latin1 = [System.Text.Encoding]::GetEncoding(28591)   # 1 byte <-> 1 char, lossless
$pattern = [regex]'(?i)(desktop(?:\\\\|\\|/))prisma'
$patched = 0
foreach ($rel in $venvs) {
    $v = Join-Path $root $rel
    if (-not (Test-Path -LiteralPath $v)) { continue }
    $files = @()
    $files += Get-ChildItem -LiteralPath $v -File -Filter 'pyvenv.cfg'
    $files += Get-ChildItem -LiteralPath (Join-Path $v 'Scripts') -File -ErrorAction SilentlyContinue
    $sp = Join-Path $v 'Lib\site-packages'
    if (Test-Path -LiteralPath $sp) {
        $files += Get-ChildItem -LiteralPath $sp -File | Where-Object { $_.Extension -eq '.pth' -or $_.Name -like '__editable__*' }
        $files += Get-ChildItem -LiteralPath $sp -Directory -Filter '*.dist-info' |
                  ForEach-Object { Get-ChildItem -LiteralPath $_.FullName -File -Filter 'direct_url.json' }
    }
    $count = 0
    foreach ($f in $files) {
        $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
        $text = $latin1.GetString($bytes)
        if (-not $pattern.IsMatch($text)) { continue }
        $fixed = $pattern.Replace($text, '${1}Sanket')
        $out = $latin1.GetBytes($fixed)
        if ($out.Length -ne $bytes.Length) { throw "Length changed for $($f.FullName); stopping." }
        if (-not $DryRun) { [System.IO.File]::WriteAllBytes($f.FullName, $out) }
        $count++
    }
    Write-Host ("{0,-20} {1} file(s) {2}" -f $rel, $count, $(if ($DryRun) { 'would change' } else { 'patched' }))
    $patched += $count
}

# ---------------------------------------------------------------- 4. restart containers
if ($running.Count) {
    Step "Starting containers again: $($running -join ', ')"
    # COMPOSE_PROJECT_NAME=prisma in .env keeps the same project, so the same data volumes.
    if ($DryRun) { Write-Host "Would run: docker compose --project-directory $new up -d $($running -join ' ')" }
    else { docker compose --project-directory $root up -d @running | Out-Host }
}

if ($DryRun) { Write-Host "`nDry run finished. Nothing was changed."; exit 0 }

# ---------------------------------------------------------------- 5. checks
Step 'Checks'
git -C $root worktree list | Out-Host
& (Join-Path $root 'backend\.venv\Scripts\pytest.exe') --version | Out-Host
& (Join-Path $root 'backend\ml\.venv\Scripts\pytest.exe') --version | Out-Host
docker compose --project-directory $root ps | Out-Host
docker volume ls --filter name=prisma_ | Out-Host

Write-Host "`nDone. Open the project from $new from now on." -ForegroundColor Green
Remove-Item -LiteralPath $PSCommandPath
