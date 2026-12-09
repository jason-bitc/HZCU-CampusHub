param([int]$Port = 8080, [ValidateSet('demo','schema-only','delivery')][string]$Profile = 'delivery', [ValidateSet('Debug','Release')][string]$Mode)
$ErrorActionPreference = 'Stop'
$modeOverride = if ($PSBoundParameters.ContainsKey('Mode')) { $Mode } else { $null }
. "$PSScriptRoot/Use-LocalConfig.ps1"
Push-Location (Join-Path $PSScriptRoot '..')
try { Invoke-CampusHubEnvironment -RunModeOverride $modeOverride -Action {
    $artifact = if ($Profile -eq 'delivery') { 'campushub-server-delivery.jar' } else { 'campushub-server-0.1.0.jar' }
    $jar = Join-Path $PSScriptRoot "../target/$artifact"
    if (!(Test-Path -LiteralPath $jar)) { throw 'Build first: mvn package' }
    & java -jar $jar "--server.port=$Port" "--spring.profiles.active=$Profile"
    if ($LASTEXITCODE -ne 0) { throw 'Backend did not start successfully; inspect configuration and migrations.' }
} } finally { Pop-Location }
