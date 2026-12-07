# No Pester/dependencies: run with pwsh -NoProfile -File scripts/install.test.ps1.
$ErrorActionPreference = 'Stop'
$Repo = Split-Path $PSScriptRoot -Parent
$global:InstallerTestCalls = [System.Collections.Generic.List[object]]::new()
$global:InstallerTestFail = ''
function Record([string]$Name, [object[]]$Arguments) {
    $global:InstallerTestCalls.Add(@{ Name = $Name; Arguments = @($Arguments); Profile = $env:DOTFILES_PROFILE })
    $global:LASTEXITCODE = 0
}
function Read-Host { throw 'Install must not prompt for connection values.' }
function Get-Command {
    param([string[]]$Name, [switch]$All, [string]$CommandType, [string]$ErrorAction)
    if ($Name -contains 'python') { [pscustomobject]@{ Source = 'python' }; return }
    Microsoft.PowerShell.Core\Get-Command @PSBoundParameters
}
# Real filesystem migration is covered by install-windows.test.ps1.
function Get-ChildItem { Record 'junction-scan' @() }
function node { Record 'node' $args; if ($args[0] -eq '--version') { 'v27.0.0-alpha.0.0.0' } else { throw 'Installer must not run an MCP configuration writer.' } }
function npm.cmd { throw 'Installer must not install MCP adapter dependencies.' }
function devtunnel { throw 'Installation must not authenticate or host a tunnel.' }
function winget { Record 'winget' $args; if ($args[0] -eq 'list') { $args[2] } }
function fzf { Record 'fzf' $args; '0.74.4' }
function git { Record 'git' $args; if ($global:InstallerTestFail -eq 'git') { $global:LASTEXITCODE = 1 } }
function python { Record 'python' $args; if ($args[0] -eq '-V') { 'Python 3.13.0' } elseif ($global:InstallerTestFail -eq 'dotbot' -and $args[0] -like '*dotbot/bin/dotbot') { $global:LASTEXITCODE = 1 } }
function Assert([bool]$Condition, [string]$Message) { if (-not $Condition) { throw $Message } }
function Reset {
    $global:InstallerTestCalls.Clear()
    $global:InstallerTestFail = ''
}

$Original = (Get-Location).Path
$env:DOTFILES_PROFILE = 'test-previous-value'
foreach ($Profile in @('personal', 'work')) {
    Reset
    & "$Repo/install.$Profile.ps1" -AgentsOnly
    $Guidance = @($global:InstallerTestCalls | Where-Object { $_.Name -eq 'python' -and $_.Arguments -contains "$Repo/install.conf-agents.yaml" })
    Assert ($Guidance.Count -eq 1 -and $Guidance[0].Profile -eq $Profile) "$Profile AgentsOnly must link the selected guide via Dotbot."
    Assert (@($global:InstallerTestCalls | Where-Object { $_.Name -eq 'python' -and $_.Arguments -contains "$Repo/install.conf-win.yaml" }).Count -eq 0) 'AgentsOnly must skip common Dotbot configuration.'
    Assert (@($global:InstallerTestCalls | Where-Object Name -eq winget).Count -eq 0) 'AgentsOnly must not install profile-specific packages.'
    Assert ($env:DOTFILES_PROFILE -eq 'test-previous-value') 'Profile environment was not restored.'
    Assert ((Get-Location).Path -eq $Original) 'Working directory was not restored.'

    Reset
    & "$Repo/install.$Profile.ps1" -DotbotArgs @('--only', 'link')
    $Dotbot = @($global:InstallerTestCalls | Where-Object { $_.Name -eq 'python' -and $_.Arguments[0] -like '*dotbot/bin/dotbot' })
    Assert ($Dotbot.Count -eq 2 -and $Dotbot[0].Arguments -contains '--only' -and $Dotbot[1].Arguments -contains '--only') 'Both Dotbot configurations must receive forwarded arguments.'
    Assert ($Dotbot[1].Profile -eq $Profile) 'Full installation lost the selected guidance profile.'
    Assert (@($global:InstallerTestCalls | Where-Object Name -eq winget).Count -ge 16) 'Shared package installation was skipped.'
    Assert (@($global:InstallerTestCalls | Where-Object { $_.Name -eq 'winget' -and $_.Arguments -contains 'Microsoft.devtunnel' }).Count -eq 0) 'Profile installers must not install Dev Tunnels.'
}

foreach ($DryRun in @('--dry-run', '-n')) {
    Reset
    & "$Repo/install.personal.ps1" -DotbotArgs @($DryRun)
    Assert (@($global:InstallerTestCalls | Where-Object Name -eq 'junction-scan').Count -eq 0) 'Dotbot dry-run must not migrate junctions.'
}

foreach ($Failure in @('git', 'dotbot')) {
    Reset
    $global:InstallerTestFail = $Failure
    $Threw = $false
    try { & "$Repo/install.work.ps1" } catch { $Threw = $true }
    Assert $Threw "Failure '$Failure' was ignored."
    Assert ((Get-Location).Path -eq $Original) 'Failed installation did not restore working directory.'
    Assert ($env:DOTFILES_PROFILE -eq 'test-previous-value') 'Failed installation did not restore profile environment.'
}
Write-Host 'Installer checks passed (entrypoints, shared steps, no MCP changes, argument forwarding, failures, directory restoration).'
