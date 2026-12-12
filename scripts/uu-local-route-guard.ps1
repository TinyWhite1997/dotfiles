param(
    [string]$Directory = "$env:ProgramFiles\UuLocalRouteGuard",
    [string]$UuDirectory = "$env:ProgramFiles\Netease\GameViewer"
)
$ErrorActionPreference = 'Stop'
$Log = Join-Path $Directory 'guard.log'
$StatePath = Join-Path $Directory 'state.json'

function Write-GuardLog($Message) {
    if ((Test-Path -LiteralPath $Log) -and (Get-Item -LiteralPath $Log).Length -gt 1MB) {
        Move-Item -LiteralPath $Log -Destination "$Log.1" -Force
    }
    Add-Content -LiteralPath $Log -Value "$(Get-Date -Format o) $Message"
}

function Test-PublicIPv4([string]$Address) {
    $Ip = [Net.IPAddress]::Parse($Address)
    if ($Ip.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork) { return $false }
    $Bytes = $Ip.GetAddressBytes()
    return -not (
        $Bytes[0] -in @(0, 10, 127) -or $Bytes[0] -ge 224 -or
        ($Bytes[0] -eq 169 -and $Bytes[1] -eq 254) -or
        ($Bytes[0] -eq 172 -and $Bytes[1] -ge 16 -and $Bytes[1] -le 31) -or
        ($Bytes[0] -eq 192 -and $Bytes[1] -eq 168) -or
        ($Bytes[0] -eq 100 -and $Bytes[1] -ge 64 -and $Bytes[1] -le 127)
    )
}

try {
    $Policy = Get-ItemProperty 'HKLM:\SOFTWARE\Palo Alto Networks\GlobalProtect\Settings'
    if ($Policy.'traffic-enforcement' -eq 'yes' -or $Policy.'enforce-globalprotect' -eq 'yes') {
        throw 'GlobalProtect enforcement is enabled; local route repair is not allowed.'
    }
    $Physical = @(Get-NetAdapter -Physical | Where-Object Status -eq 'Up').ifIndex
    $AllRoutes = @(Get-NetRoute -AddressFamily IPv4 -PolicyStore ActiveStore)
    $Gateway = $AllRoutes |
        Where-Object { $_.DestinationPrefix -eq '0.0.0.0/0' -and $_.InterfaceIndex -in $Physical -and $_.NextHop -ne '0.0.0.0' } |
        Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1
    if (-not $Gateway) {
        Write-GuardLog 'No physical IPv4 gateway; waiting for the next scheduled check.'
        return
    }
    $Names = @('GameViewer.exe', 'GameViewerServer.exe', 'GameViewerService.exe', 'GameViewerHealthd.exe')
    $Programs = foreach ($Name in $Names) {
        Join-Path $UuDirectory $Name
        Join-Path "$UuDirectory\bin" $Name
    }
    $Processes = @(Get-CimInstance Win32_Process |
        Where-Object { $_.Name -in $Names -and $_.ExecutablePath -in $Programs })
    $Connections = @(Get-NetTCPConnection |
        Where-Object { $_.State -eq 'Established' -and $_.OwningProcess -in $Processes.ProcessId })
    $VpnAdapters = @(Get-NetAdapter | Where-Object InterfaceDescription -like 'PANGP*').ifIndex
    $VpnAddresses = @(Get-NetIPAddress | Where-Object InterfaceIndex -in $VpnAdapters).IPAddress
    $WrongConnections = @($Connections | Where-Object LocalAddress -in $VpnAddresses)
    $State = [pscustomobject]@{ Destinations = @(); Routes = @(); LastRestart = $null }
    if (Test-Path -LiteralPath $StatePath) {
        $State = Get-Content -LiteralPath $StatePath -Raw | ConvertFrom-Json
    }
    $Destinations = @(@($State.Destinations) + @($Connections.RemoteAddress) |
        Where-Object { $_ -and (Test-PublicIPv4 $_) } | Sort-Object -Unique)
    $Routes = @()
    $AddedRoute = $false
    foreach ($Address in $Destinations) {
        $Prefix = "$Address/32"
        $Existing = @($AllRoutes | Where-Object DestinationPrefix -eq $Prefix)
        $Previous = @($State.Routes | Where-Object DestinationPrefix -eq $Prefix)
        foreach ($Old in $Previous) {
            if ($Old.InterfaceIndex -ne $Gateway.InterfaceIndex -or $Old.NextHop -ne $Gateway.NextHop) {
                $Stale = @($Existing | Where-Object {
                    $_.InterfaceIndex -eq $Old.InterfaceIndex -and $_.NextHop -eq $Old.NextHop
                })
                $Stale | Remove-NetRoute -Confirm:$false
                $Existing = @($Existing | Where-Object { $_ -notin $Stale })
            }
        }
        $Direct = @($Existing | Where-Object {
            $_.InterfaceIndex -eq $Gateway.InterfaceIndex -and $_.NextHop -eq $Gateway.NextHop
        })
        if (-not $Direct) {
            if ($Existing) { throw "A conflicting host route already exists for $Address." }
            New-NetRoute -DestinationPrefix $Prefix -InterfaceIndex $Gateway.InterfaceIndex `
                -NextHop $Gateway.NextHop -PolicyStore ActiveStore | Out-Null
            $AddedRoute = $true
            Write-GuardLog "Added $Prefix via $($Gateway.NextHop) on interface $($Gateway.InterfaceIndex)."
        }
        $Routes += [pscustomobject]@{
            DestinationPrefix = $Prefix
            InterfaceIndex = $Gateway.InterfaceIndex
            NextHop = $Gateway.NextHop
        }
    }
    $State.Destinations = $Destinations
    $State.Routes = $Routes
    $RestartDue = $AddedRoute -or -not $State.LastRestart -or
        ((Get-Date) - [datetime]::Parse($State.LastRestart)).TotalMinutes -ge 5
    if ($WrongConnections -and $RestartDue) {
        $State.LastRestart = (Get-Date).ToString('o')
        $State | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $StatePath
        Write-GuardLog "Restarting UU: $($WrongConnections.Count) established connection(s) use GlobalProtect."
        $Ui = @($Processes | Where-Object Name -eq 'GameViewer.exe')
        foreach ($Process in $Ui) { Stop-Process -Id $Process.ProcessId -Force }
        Restart-Service -Name GameViewerService
        if ($Ui) { Start-ScheduledTask -TaskName 'UU-LocalRouteGuard-UI' }
    } elseif ($WrongConnections) {
        Write-GuardLog 'UU still has VPN-bound connections; restart cooldown is five minutes.'
    }
    $State | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $StatePath
} catch {
    Write-GuardLog "ERROR: $($_.Exception.Message)"
    throw
}
