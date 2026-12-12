$ErrorActionPreference = 'Stop'
foreach ($File in @('uu-local-route-guard.ps1', 'install-uu-local-route-guard.ps1')) {
    $Tokens = $null
    $Errors = $null
    $null = [System.Management.Automation.Language.Parser]::ParseFile(
        (Join-Path $PSScriptRoot $File), [ref]$Tokens, [ref]$Errors)
    if ($Errors.Count) { throw $Errors[0] }
}
$Root = Join-Path ([IO.Path]::GetTempPath()) "uu-route-tests-$([guid]::NewGuid())"
New-Item -ItemType Directory -Path $Root | Out-Null
$UuDirectory = 'C:\Program Files\Netease\GameViewer'

function Get-ItemProperty { param($Path) $script:Fixture.Policy }
function Get-NetAdapter {
    param([switch]$Physical)
    [pscustomobject]@{ ifIndex = 9; Status = 'Up'; InterfaceDescription = 'Wi-Fi' }
    if (-not $Physical) {
        [pscustomobject]@{ ifIndex = 16; Status = 'Up'; InterfaceDescription = 'PANGP Virtual Ethernet Adapter Secure' }
    }
}
function Get-NetRoute { param($AddressFamily, $PolicyStore) $script:Fixture.Routes }
function Get-CimInstance {
    param($ClassName)
    [pscustomobject]@{ Name = 'GameViewer.exe'; ExecutablePath = "$UuDirectory\bin\GameViewer.exe"; ProcessId = 101 }
    [pscustomobject]@{ Name = 'GameViewerServer.exe'; ExecutablePath = "$UuDirectory\bin\GameViewerServer.exe"; ProcessId = 102 }
}
function Get-NetTCPConnection { $script:Fixture.Connections }
function Get-NetIPAddress { [pscustomobject]@{ InterfaceIndex = 16; IPAddress = '10.10.8.185' } }
function New-NetRoute {
    param($DestinationPrefix, $InterfaceIndex, $NextHop, $PolicyStore)
    if ($PolicyStore -ne 'ActiveStore') { throw 'Tests must never create persistent routes.' }
    $script:Fixture.Added += $DestinationPrefix
}
function Remove-NetRoute {
    param([Parameter(ValueFromPipeline)]$InputObject, [switch]$Confirm)
    process { $script:Fixture.Removed += $InputObject.DestinationPrefix }
}
function Stop-Process { param($Id, [switch]$Force) $script:Fixture.Stopped += $Id }
function Restart-Service { param($Name) $script:Fixture.Restarts += $Name }
function Start-ScheduledTask { param($TaskName) $script:Fixture.Started += $TaskName }

function Reset-Fixture {
    $script:Fixture = @{
        Policy = [pscustomobject]@{ 'traffic-enforcement' = 'no'; 'enforce-globalprotect' = 'no' }
        Routes = @([pscustomobject]@{
            DestinationPrefix = '0.0.0.0/0'; InterfaceIndex = 9; NextHop = '192.168.31.1'
            RouteMetric = 0; InterfaceMetric = 30
        })
        Connections = @()
        Added = @(); Removed = @(); Stopped = @(); Restarts = @(); Started = @()
    }
    $StatePath = Join-Path $Root 'state.json'
    if (Test-Path -LiteralPath $StatePath) { Remove-Item -LiteralPath $StatePath }
}

try {
    Reset-Fixture
    $Fixture.Connections = @(
        [pscustomobject]@{ State = 'Established'; OwningProcess = 102; LocalAddress = '10.10.8.185'; RemoteAddress = '34.95.122.33' }
        [pscustomobject]@{ State = 'Established'; OwningProcess = 102; LocalAddress = '10.10.8.185'; RemoteAddress = '192.168.31.2' }
        [pscustomobject]@{ State = 'Established'; OwningProcess = 102; LocalAddress = '::1'; RemoteAddress = '2606:4700::1111' }
        [pscustomobject]@{ State = 'Established'; OwningProcess = 999; LocalAddress = '10.10.8.185'; RemoteAddress = '1.1.1.1' }
    )
    . "$PSScriptRoot\uu-local-route-guard.ps1" -Directory $Root -UuDirectory $UuDirectory
    if (($Fixture.Added -join ',') -ne '34.95.122.33/32') { throw 'Must learn only public UU IPv4 destinations.' }
    if (($Fixture.Stopped -join ',') -ne '101' -or ($Fixture.Restarts -join ',') -ne 'GameViewerService' -or
        ($Fixture.Started -join ',') -ne 'UU-LocalRouteGuard-UI') { throw 'Did not restart and reopen the correct UU processes.' }
    $Fixture.Added = @(); $Fixture.Restarts = @()
    $Fixture.Routes += [pscustomobject]@{
        DestinationPrefix = '34.95.122.33/32'; InterfaceIndex = 9; NextHop = '192.168.31.1'
    }
    . "$PSScriptRoot\uu-local-route-guard.ps1" -Directory $Root -UuDirectory $UuDirectory
    if ($Fixture.Added -or $Fixture.Restarts) { throw 'Existing routes and restart cooldown must prevent repeated changes.' }
    $Fixture.Connections = @()
    $Fixture.Routes = @($Fixture.Routes | Where-Object DestinationPrefix -eq '0.0.0.0/0')
    . "$PSScriptRoot\uu-local-route-guard.ps1" -Directory $Root -UuDirectory $UuDirectory
    if (($Fixture.Added -join ',') -ne '34.95.122.33/32') { throw 'Known routes must be restored after reboot without a live UU connection.' }

    $Fixture.Added = @()
    $Fixture.Routes[0].NextHop = '192.168.50.1'
    $Fixture.Routes += [pscustomobject]@{
        DestinationPrefix = '34.95.122.33/32'; InterfaceIndex = 9; NextHop = '192.168.31.1'
    }
    . "$PSScriptRoot\uu-local-route-guard.ps1" -Directory $Root -UuDirectory $UuDirectory
    if (-not $Fixture.Removed -or -not $Fixture.Added) { throw 'Gateway changes must replace only the previously managed host route.' }

    Reset-Fixture
    $Fixture.Routes = @()
    . "$PSScriptRoot\uu-local-route-guard.ps1" -Directory $Root -UuDirectory $UuDirectory
    if ($Fixture.Added -or $Fixture.Restarts) { throw 'No physical gateway must not trigger changes.' }

    Reset-Fixture
    $Fixture.Policy.'traffic-enforcement' = 'yes'
    $Rejected = $false
    try { . "$PSScriptRoot\uu-local-route-guard.ps1" -Directory $Root -UuDirectory $UuDirectory } catch {
        if ($_.Exception.Message -notlike '*enforcement is enabled*') { throw }
        $Rejected = $true
    }
    if (-not $Rejected -or $Fixture.Added) { throw 'Must refuse to override enforced GlobalProtect policy.' }

    Reset-Fixture
    $Fixture.Connections = @(
        [pscustomobject]@{ State = 'Established'; OwningProcess = 102; LocalAddress = '10.10.8.185'; RemoteAddress = '34.95.122.33' }
    )
    $Fixture.Routes += [pscustomobject]@{
        DestinationPrefix = '34.95.122.33/32'; InterfaceIndex = 99; NextHop = '192.168.99.1'
    }
    $Rejected = $false
    try { . "$PSScriptRoot\uu-local-route-guard.ps1" -Directory $Root -UuDirectory $UuDirectory } catch {
        if ($_.Exception.Message -notlike '*conflicting host route*') { throw }
        $Rejected = $true
    }
    if (-not $Rejected -or $Fixture.Removed -or $Fixture.Restarts) { throw 'Conflicting routes must not be overwritten.' }

    Reset-Fixture
    [pscustomobject]@{ Destinations = @(); Routes = @(); LastRestart = (Get-Date).ToString('o') } |
        ConvertTo-Json | Set-Content -LiteralPath (Join-Path $Root 'state.json')
    $Fixture.Connections = @(
        [pscustomobject]@{ State = 'Established'; OwningProcess = 102; LocalAddress = '10.10.8.185'; RemoteAddress = '34.95.122.33' }
    )
    . "$PSScriptRoot\uu-local-route-guard.ps1" -Directory $Root -UuDirectory $UuDirectory
    if (-not $Fixture.Added -or -not $Fixture.Restarts) { throw 'Newly learned routes must reconnect UU without waiting for the repeated-restart cooldown.' }
    Write-Host 'UU route guard checks passed.'
} finally {
    Remove-Item -LiteralPath $Root -Recurse -Force
}
