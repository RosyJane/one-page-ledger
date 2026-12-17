$ErrorActionPreference = 'Stop'
$port = 8765

$interfaces = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
    Where-Object {
        $_.OperationalStatus -eq 'Up' -and
        $_.NetworkInterfaceType -notin @('Loopback', 'Tunnel')
    }

$candidates = foreach ($nic in $interfaces) {
    $properties = $nic.GetIPProperties()
    $hasGateway = $properties.GatewayAddresses.Count -gt 0
    foreach ($unicast in $properties.UnicastAddresses) {
        if ($unicast.Address.AddressFamily -eq 'InterNetwork' -and $unicast.Address.ToString() -notlike '169.254.*') {
            [PSCustomObject]@{
                Name       = $nic.Name
                Address    = $unicast.Address.ToString()
                HasGateway = $hasGateway
            }
        }
    }
}

$selected = $candidates |
    Where-Object { $_.Name -match 'WLAN|Wi-Fi|Wireless|无线' -and $_.HasGateway } |
    Select-Object -First 1

if (-not $selected) {
    $selected = $candidates | Where-Object { $_.HasGateway } | Select-Object -First 1
}

if (-not $selected) {
    throw '没有找到可用的 Wi-Fi 或局域网地址，请先连接网络。'
}

$url = "http://$($selected.Address):$port/"
Write-Host ''
Write-Host '一页账 · 手机访问已准备就绪' -ForegroundColor Green
Write-Host "请让手机和电脑连接同一个 Wi-Fi，然后在手机浏览器打开："
Write-Host $url -ForegroundColor Cyan
Write-Host ''
Write-Host '保持这个窗口开启；按 Ctrl+C 可停止服务。'
Write-Host ''

Set-Location -LiteralPath $PSScriptRoot
python -m http.server $port --bind 0.0.0.0
