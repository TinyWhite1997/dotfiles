param(
    [switch]$Uninstall,
    [string]$UuDirectory = "$env:ProgramFiles\Netease\GameViewer"
)
$ErrorActionPreference = 'Stop'
$Directory = "$env:ProgramFiles\UuLocalRouteGuard"
$Name = 'UU-LocalRouteGuard'
$UiName = "$Name-UI"
$Group = 'UU Local Route Guard'
$Admin = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $Admin.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run this installer from an elevated PowerShell window.'
}
if ($Uninstall) {
    foreach ($TaskName in @($Name, $UiName)) {
        $Task = Get-ScheduledTask | Where-Object TaskName -eq $TaskName
        if ($Task) {
            Stop-ScheduledTask -InputObject $Task
            Unregister-ScheduledTask -InputObject $Task -Confirm:$false
        }
    }
    Get-NetFirewallRule | Where-Object Group -eq $Group | Remove-NetFirewallRule
    $StatePath = Join-Path $Directory 'state.json'
    if (Test-Path -LiteralPath $StatePath) {
        $State = Get-Content -LiteralPath $StatePath -Raw | ConvertFrom-Json
        $Routes = @(Get-NetRoute -AddressFamily IPv4 -PolicyStore ActiveStore)
        foreach ($Route in $State.Routes) {
            $Routes | Where-Object {
                $_.DestinationPrefix -eq $Route.DestinationPrefix -and
                $_.InterfaceIndex -eq $Route.InterfaceIndex -and $_.NextHop -eq $Route.NextHop
            } |
                Remove-NetRoute -Confirm:$false
        }
    }
    foreach ($File in @('uu-local-route-guard.ps1', 'install-uu-local-route-guard.ps1', 'state.json', 'guard.log', 'guard.log.1')) {
        $Path = Join-Path $Directory $File
        if (Test-Path -LiteralPath $Path) { Remove-Item -LiteralPath $Path }
    }
    Write-Host 'Removed UU route tasks, firewall rules, and managed active routes.'
    return
}
Get-Service -Name GameViewerService | Out-Null
$Ui = Join-Path $UuDirectory 'bin\GameViewer.exe'
if (-not (Test-Path -LiteralPath $Ui)) { throw "UU executable not found: $Ui" }
$Policy = Get-ItemProperty 'HKLM:\SOFTWARE\Palo Alto Networks\GlobalProtect\Settings'
if ($Policy.'traffic-enforcement' -eq 'yes' -or $Policy.'enforce-globalprotect' -eq 'yes') {
    throw 'GlobalProtect enforcement is enabled; refusing to install.'
}
New-Item -ItemType Directory -Path $Directory -Force | Out-Null
$ExistingTask = Get-ScheduledTask | Where-Object TaskName -eq $Name
if ($ExistingTask) {
    Disable-ScheduledTask -InputObject $ExistingTask | Out-Null
    Stop-ScheduledTask -InputObject $ExistingTask
}
if ($PSScriptRoot -ne $Directory) {
    Copy-Item -LiteralPath "$PSScriptRoot\uu-local-route-guard.ps1", $PSCommandPath -Destination $Directory -Force
}
$User = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$UiAction = New-ScheduledTaskAction -Execute $Ui -WorkingDirectory (Split-Path $Ui)
$UiPrincipal = New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited
$UiSettings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $UiName -Action $UiAction -Principal $UiPrincipal -Settings $UiSettings `
    -Description 'Reopen the UU interface in its existing user session after route repair.' -Force | Out-Null
$Arguments = "-NoProfile -NonInteractive -File `"$Directory\uu-local-route-guard.ps1`" -UuDirectory `"$UuDirectory`""
$Action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" `
    -Argument $Arguments
$Triggers = @(
    New-ScheduledTaskTrigger -AtStartup
    New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
)
$Principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$Settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 2) `
    -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
foreach ($Location in @($UuDirectory, "$UuDirectory\bin")) {
    foreach ($Executable in @('GameViewer.exe', 'GameViewerServer.exe', 'GameViewerService.exe', 'GameViewerHealthd.exe')) {
        $Program = Join-Path $Location $Executable
        if (Test-Path -LiteralPath $Program) {
            $RuleName = "$Name-$([IO.Path]::GetFileName($Location))-$Executable-IPv6"
            if (-not (Get-NetFirewallRule | Where-Object Name -eq $RuleName)) {
                New-NetFirewallRule -Name $RuleName -DisplayName "UU IPv4 only: $Program" -Group $Group `
                    -Direction Outbound -Action Block -Program $Program -RemoteAddress '::/1', '8000::/1' -Profile Any | Out-Null
            }
        }
    }
}
Register-ScheduledTask -TaskName $Name -Action $Action -Trigger $Triggers -Principal $Principal -Settings $Settings `
    -Description 'Restore known UU IPv4 host routes at boot and every minute; restart VPN-bound UU connections with a five-minute cooldown.' `
    -Force | Out-Null
Start-ScheduledTask -TaskName $Name
Write-Host "Installed $Name. State and logs: $Directory"
Write-Host 'Only observed TCP IPv4 destinations are learned; UDP-only peers are not covered.'
Write-Host "Uninstall: & `"$Directory\install-uu-local-route-guard.ps1`" -Uninstall"
