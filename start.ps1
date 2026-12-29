[CmdletBinding()]
param([switch]$Lan)

$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    if (-not (Get-Command node -ErrorAction SilentlyContinue) -or
        [version](& node -p "process.versions.node") -lt [version]'24.12.0') {
        throw 'Lorekeeper requires Node.js 24.12 or newer.'
    }
    function Invoke-LorekeeperNpm {
        & npm.cmd @args
        if ($LASTEXITCODE -ne 0) { throw "npm $args failed ($LASTEXITCODE)" }
    }
    if (-not (Test-Path node_modules)) { Invoke-LorekeeperNpm ci }
    if (-not (Test-Path dist/index.html)) { Invoke-LorekeeperNpm run build }
    if (-not (Test-Path build/server/main.js)) { Invoke-LorekeeperNpm run build:server }
    $options = @('--open')
    if ($Lan) { $options += '--lan' }
    & node build/server/main.js @options
    if ($LASTEXITCODE -ne 0) { throw "Server exited with code $LASTEXITCODE" }
} finally {
    Pop-Location
}
