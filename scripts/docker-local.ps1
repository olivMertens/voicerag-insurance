<#
.SYNOPSIS
    Build and run Myrtille locally in containers (Docker or Podman).

.DESCRIPTION
    Wraps compose.yaml. Uses `docker compose` when Docker is installed, otherwise
    Podman with podman-compose. On managed devices that block public package
    registries, the npm registry and Python index configured in your user-level
    npm/pip settings are passed as build arguments, so no mirror URL is written
    to the repository.

    With a Podman WSL machine using user-mode networking, published ports are not
    forwarded to Windows automatically; the script registers them with gvproxy
    (http://localhost only) on `up` and removes them on `down`.

.EXAMPLE
    pwsh scripts/docker-local.ps1            # build + start, UI on http://localhost:8000
    pwsh scripts/docker-local.ps1 logs       # follow the logs
    pwsh scripts/docker-local.ps1 down       # stop and remove the containers
#>
param(
    [ValidateSet('up', 'build', 'down', 'logs', 'ps')]
    [string]$Action = 'up',
    # Ignore the user-level npm/pip mirrors and use the public registries.
    [switch]$PublicRegistries
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$ports = @(8000, 8765)

function Test-Podman { & podman info *> $null; return $LASTEXITCODE -eq 0 }

function Get-ComposeCommand {
    if (Get-Command docker -ErrorAction SilentlyContinue) {
        & docker compose version *> $null
        if ($LASTEXITCODE -eq 0) { return @('docker', 'compose') }
    }
    if (-not (Get-Command podman -ErrorAction SilentlyContinue)) {
        throw 'Neither Docker nor Podman is installed.'
    }
    if (-not (Test-Podman)) {
        Write-Host 'Starting the Podman machine...'
        & podman machine start *> $null
        if (-not (Test-Podman)) {
            # The API socket sometimes stays inactive after a WSL machine restart.
            & podman machine ssh 'sudo systemctl start podman.socket' *> $null
        }
        if (-not (Test-Podman)) { throw 'Podman is not reachable (podman machine start / podman info).' }
    }
    if (Get-Command podman-compose -ErrorAction SilentlyContinue) { return @('podman-compose') }
    & python -m podman_compose version *> $null
    if ($LASTEXITCODE -eq 0) { return @('python', '-m', 'podman_compose') }
    throw 'Install a compose provider: pip install --user podman-compose (or Docker Compose).'
}

function Test-PodmanUserModeNetworking {
    if (-not $IsWindows -and $PSVersionTable.PSEdition -eq 'Core') { return $false }
    $value = "$(& podman machine inspect --format '{{.UserModeNetworking}}' 2>$null)".Trim()
    return $value -eq 'true'
}

function Invoke-GvproxyForward([ValidateSet('expose', 'unexpose')] [string]$Verb) {
    $lines = foreach ($port in $ports) {
        $body = if ($Verb -eq 'expose') {
            "{`"local`":`"127.0.0.1:$port`",`"remote`":`"192.168.127.2:$port`",`"protocol`":`"tcp`"}"
        } else {
            "{`"local`":`"127.0.0.1:$port`",`"protocol`":`"tcp`"}"
        }
        "curl -s -m 5 -X POST http://192.168.127.1/services/forwarder/$Verb -d '$body' >/dev/null 2>&1 || true"
    }
    $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($lines -join "`n") + "`n"))
    & podman machine ssh "echo $b64 | base64 -d | sh" *> $null
}

function Get-NpmRegistry {
    if ($env:NPM_REGISTRY) { return $env:NPM_REGISTRY }
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { return '' }
    $registry = "$(& npm config get registry 2>$null)".Trim()
    if ($registry -match '^https?://' -and $registry -notmatch 'registry\.npmjs\.org') { return $registry }
    return ''
}

function Get-PipIndexUrl {
    if ($env:PIP_INDEX_URL) { return $env:PIP_INDEX_URL }
    $config = & python -m pip config list 2>$null
    $match = $config | Select-String -Pattern "^global\.index-url='(.+)'$" | Select-Object -First 1
    if ($match) { return $match.Matches[0].Groups[1].Value }
    return ''
}

if ($PublicRegistries) {
    $env:NPM_REGISTRY = ''
    $env:PIP_INDEX_URL = ''
} else {
    $env:NPM_REGISTRY = Get-NpmRegistry
    $env:PIP_INDEX_URL = Get-PipIndexUrl
}

if ($Action -in @('up', 'build') -and -not (Test-Path 'app/backend/.env')) {
    throw 'Missing app/backend/.env: copy app/backend/.env.example and fill in your Azure settings.'
}

$compose = @(Get-ComposeCommand)
$forwardPorts = $compose[0] -ne 'docker' -and (Test-PodmanUserModeNetworking)
if ($forwardPorts) {
    # gvproxy reaches the containers through the VM interface; Windows only gets 127.0.0.1.
    $env:MYRTILLE_BIND_ADDRESS = '0.0.0.0'
}

$composeArgs = @(switch ($Action) {
    'up'    { 'up', '-d', '--build' }
    'build' { 'build' }
    'down'  { 'down' }
    'logs'  { 'logs', '-f' }
    'ps'    { 'ps' }
})

Write-Host "Engine: $($compose -join ' ') | npm mirror: $([bool]$env:NPM_REGISTRY) | Python index mirror: $([bool]$env:PIP_INDEX_URL) | gvproxy forwarding: $forwardPorts"
$exe = $compose[0]
$prefix = @($compose | Select-Object -Skip 1)
& $exe @prefix @composeArgs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if ($forwardPorts -and $Action -eq 'up') {
    Invoke-GvproxyForward unexpose
    Invoke-GvproxyForward expose
}
if ($forwardPorts -and $Action -eq 'down') {
    Invoke-GvproxyForward unexpose
}

if ($Action -eq 'up') {
    Write-Host ''
    Write-Host 'Myrtille  : http://localhost:8000'
    Write-Host 'API       : http://localhost:8765/health'
    Write-Host 'Logs      : pwsh scripts/docker-local.ps1 logs'
}
