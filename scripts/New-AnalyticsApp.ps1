#Requires -Version 5.1
<#
  .SYNOPSIS
    Legt die App-Registrierung M365-Analytics an und weist die Leserechte aus catalog/permissions.json zu.

  .DESCRIPTION
    Dasselbe Muster wie New-MigrationApp im Tenant-Migration-Tool, aber nur die Analytics-Richtung:
    Application Permissions je Workload plus die Verzeichnisrolle Global Reader.
    Schreibrechte werden nicht vergeben. Der Lauf der Webapp nutzt danach Client Credentials.

  .EXAMPLE
    ./scripts/New-AnalyticsApp.ps1 -TenantId contoso.onmicrosoft.com
#>
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][string]$TenantId,
    [string]$DisplayName,
    [ValidateRange(1, 730)][int]$SecretValidityDays = 7
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$catalogPath = Join-Path $PSScriptRoot '..\catalog\permissions.json'
$catalog = Get-Content -LiteralPath $catalogPath -Raw -Encoding utf8 | ConvertFrom-Json
if (-not $DisplayName) { $DisplayName = [string]$catalog.appDisplayName }

$permissions = @(
    $catalog.workloads |
        Where-Object { $_.status -eq 'Verfuegbar' -and $_.api -eq 'Microsoft Graph' } |
        ForEach-Object { $_.permissions } |
        Where-Object { $_ } |
        Sort-Object -Unique
)
$needsExchange = @(
    $catalog.workloads |
        Where-Object { $_.status -eq 'Verfuegbar' -and $_.permissions -contains 'Exchange.ManageAsApp' }
).Count -gt 0

if (-not (Get-Command Invoke-MgGraphRequest -ErrorAction SilentlyContinue)) {
    throw 'Das Modul Microsoft.Graph wird gebraucht. Install-Module Microsoft.Graph, dann Connect ist in diesem Skript enthalten.'
}

Write-Host "Bootstrap '$DisplayName' in $TenantId"
Write-Host ("Graph-Leserechte: {0}" -f ($permissions -join ', '))
if ($needsExchange) { Write-Host 'Zusätzlich: Exchange.ManageAsApp und Verzeichnisrolle Global Reader.' }

if (-not $PSCmdlet.ShouldProcess($TenantId, "App '$DisplayName' anlegen und berechtigen")) { return }

Connect-MgGraph -TenantId $TenantId -Scopes @($catalog.bootstrapScopes) -NoWelcome

function ConvertTo-GraphJson {
    param($Value)
    # Ein einzelnes Array-Element darf nicht zum Objekt zusammenfallen.
    if ($Value -is [System.Collections.IList] -and -not ($Value -is [string])) {
        $items = @($Value | ForEach-Object { ConvertTo-GraphJson $_ })
        return '[' + ($items -join ',') + ']'
    }
    if ($Value -is [System.Collections.IDictionary] -or $Value -is [pscustomobject]) {
        $pairs = @()
        foreach ($key in @($Value.Keys)) {
            $pairs += ('"' + ($key -replace '\\','\\\\' -replace '"','\"') + '":' + (ConvertTo-GraphJson $Value[$key]))
        }
        return '{' + ($pairs -join ',') + '}'
    }
    if ($null -eq $Value) { return 'null' }
    return ($Value | ConvertTo-Json -Compress)
}

function Invoke-Graph {
    param([string]$Uri, [string]$Method = 'GET', $Body)
    $params = @{ Uri = $Uri; Method = $Method }
    if ($PSBoundParameters.ContainsKey('Body')) {
        $params.Body = ConvertTo-GraphJson $Body
        $params.ContentType = 'application/json'
    }
    Invoke-MgGraphRequest @params
}

$org = @(Invoke-Graph -Uri 'https://graph.microsoft.com/v1.0/organization?$select=id,displayName').value | Select-Object -First 1
Write-Host "Tenant: $($org.displayName) ($($org.id))"

$escaped = $DisplayName.Replace("'", "''")
$existing = @(Invoke-Graph -Uri "https://graph.microsoft.com/v1.0/applications?`$filter=displayName eq '$escaped'&`$select=id,appId,displayName").value
$app = $existing | Select-Object -First 1
if (-not $app) {
    $app = Invoke-Graph -Uri 'https://graph.microsoft.com/v1.0/applications' -Method POST -Body @{
        displayName = $DisplayName
        signInAudience = [string]$catalog.signInAudience
        notes = 'Read-only App für M365 Analytics.'
    }
    Write-Host "App-Registrierung erstellt: $($app.appId)"
    Start-Sleep -Seconds 10
}
else {
    Write-Host "App-Registrierung vorhanden: $($app.appId)"
}

$sp = @(Invoke-Graph -Uri "https://graph.microsoft.com/v1.0/servicePrincipals?`$filter=appId eq '$($app.appId)'&`$select=id,appId").value | Select-Object -First 1
if (-not $sp) {
    $sp = Invoke-Graph -Uri 'https://graph.microsoft.com/v1.0/servicePrincipals' -Method POST -Body @{ appId = $app.appId }
    Write-Host "Service Principal erstellt."
    Start-Sleep -Seconds 5
}

function Get-ResourceServicePrincipal {
    param([string]$AppId)
    $found = @(Invoke-Graph -Uri "https://graph.microsoft.com/v1.0/servicePrincipals?`$filter=appId eq '$AppId'&`$select=id,appRoles").value | Select-Object -First 1
    if ($found) { return $found }
    return Invoke-Graph -Uri 'https://graph.microsoft.com/v1.0/servicePrincipals' -Method POST -Body @{ appId = $AppId }
}

function Grant-AppRole {
    param($Resource, [string]$Permission, [string]$KnownRoleId)
    $role = @($Resource.appRoles) | Where-Object { $_.value -eq $Permission -and @($_.allowedMemberTypes) -contains 'Application' } | Select-Object -First 1
    $roleId = if ($role) { [string]$role.id } else { $KnownRoleId }
    if (-not $roleId) { throw "Permission '$Permission' ist an diesem Dienstprinzipal nicht vorhanden." }
    $body = @{ principalId = $sp.id; resourceId = $Resource.id; appRoleId = $roleId }
    try {
        $null = Invoke-Graph -Uri "https://graph.microsoft.com/v1.0/servicePrincipals/$($sp.id)/appRoleAssignedTo" -Method POST -Body $body
        Write-Host "Erteilt: $Permission"
    }
    catch {
        if ($_.Exception.Message -match 'already exists') { Write-Host "Bereits erteilt: $Permission" }
        else { throw }
    }
    return $roleId
}

$graphSp = Get-ResourceServicePrincipal -AppId ([string]$catalog.graphAppId)
$graphAccess = @()
foreach ($permission in $permissions) {
    $roleId = Grant-AppRole -Resource $graphSp -Permission $permission
    $graphAccess += @{ id = $roleId; type = 'Role' }
}

$exchangeAccess = @()
if ($needsExchange) {
    $exchangeSp = Get-ResourceServicePrincipal -AppId ([string]$catalog.exchangeAppId)
    $exchangeRoleId = Grant-AppRole -Resource $exchangeSp -Permission 'Exchange.ManageAsApp' -KnownRoleId ([string]$catalog.exchangeManageRoleId)
    $exchangeAccess += @{ id = $exchangeRoleId; type = 'Role' }
}

$required = @(
    @{ resourceAppId = [string]$catalog.graphAppId; resourceAccess = $graphAccess }
)
if ($exchangeAccess.Count) {
    $required += @{ resourceAppId = [string]$catalog.exchangeAppId; resourceAccess = $exchangeAccess }
}
$null = Invoke-Graph -Uri "https://graph.microsoft.com/v1.0/applications/$($app.id)" -Method PATCH -Body @{
    requiredResourceAccess = $required
}

foreach ($directoryRole in @($catalog.directoryRoles)) {
    $roles = @(Invoke-Graph -Uri 'https://graph.microsoft.com/v1.0/directoryRoles?$select=id,roleTemplateId').value
    $role = $roles | Where-Object { $_.roleTemplateId -eq $directoryRole.templateId } | Select-Object -First 1
    if (-not $role) {
        $role = Invoke-Graph -Uri 'https://graph.microsoft.com/v1.0/directoryRoles' -Method POST -Body @{ roleTemplateId = [string]$directoryRole.templateId }
    }
    $ref = @{ '@odata.id' = "https://graph.microsoft.com/v1.0/directoryObjects/$($sp.id)" }
    try {
        $null = Invoke-Graph -Uri "https://graph.microsoft.com/v1.0/directoryRoles/$($role.id)/members/`$ref" -Method POST -Body $ref
        Write-Host "Verzeichnisrolle zugewiesen: $($directoryRole.name)"
    }
    catch {
        if ($_.Exception.Message -match 'already exist') { Write-Host "Verzeichnisrolle bereits zugewiesen: $($directoryRole.name)" }
        else { throw }
    }
}

$end = (Get-Date).ToUniversalTime().AddDays($SecretValidityDays).ToString('o')
$secret = Invoke-Graph -Uri "https://graph.microsoft.com/v1.0/applications/$($app.id)/addPassword" -Method POST -Body @{
    passwordCredential = @{ displayName = "M365 Analytics $(Get-Date -Format 'yyyy-MM-dd')"; endDateTime = $end }
}
Write-Host "Client-Id: $($app.appId)"
Write-Host "Tenant-Id: $($org.id)"
Write-Host "Secret gültig bis $($secret.endDateTime). Es wird nur jetzt angezeigt."
Write-Host $secret.secretText
[pscustomobject]@{
    TenantId = $org.id
    ClientId = $app.appId
    DisplayName = $DisplayName
    ExpiresOn = $secret.endDateTime
}
