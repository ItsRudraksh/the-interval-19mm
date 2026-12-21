#Requires -Version 7.0
<#
.SYNOPSIS
    Installs dependencies, builds, and launches "The Interval" (Creation of Adam WebGPU experience).
.PARAMETER Dev
    Run Vite dev server with HMR instead of a production build + preview.
.PARAMETER Port
    Local TCP port for the preview/dev server (default: 4173).
#>
param(
    [switch]$Dev,
    [int]$Port = 4173
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

Push-Location $PSScriptRoot
try {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        throw "Node.js is not installed or not on PATH. Install Node 20+ (tested on 24.12) and retry."
    }

    Write-Host "Node version: $(node -v) | npm version: $(npm -v)" -ForegroundColor Cyan

    if (-not (Test-Path (Join-Path $PSScriptRoot 'node_modules'))) {
        Write-Host "Installing dependencies via npm ci..." -ForegroundColor Yellow
        npm ci
        if ($LASTEXITCODE -ne 0) { throw "npm ci failed with exit code $LASTEXITCODE" }
    } else {
        Write-Host "node_modules already present; skipping npm ci." -ForegroundColor DarkGray
    }

    $url = "http://127.0.0.1:$Port"

    if ($Dev) {
        Write-Host "Starting Vite dev server at $url ..." -ForegroundColor Green
        Write-Host "Press D in the browser to confirm NVIDIA RTX 3050 WebGPU and live FPS." -ForegroundColor Cyan
        Start-Job -ScriptBlock {
            param($targetUrl)
            Start-Sleep -Seconds 2
            Start-Process $targetUrl
        } -ArgumentList $url | Out-Null

        npm run dev -- --host 127.0.0.1 --port $Port
    } else {
        Write-Host "Running typecheck & production build..." -ForegroundColor Yellow
        npm run build
        if ($LASTEXITCODE -ne 0) { throw "Production build failed with exit code $LASTEXITCODE" }

        Write-Host "Serving production build at $url ..." -ForegroundColor Green
        Write-Host "Press D in Brave/Chrome to confirm NVIDIA RTX 3050 WebGPU and live FPS." -ForegroundColor Cyan
        Start-Job -ScriptBlock {
            param($targetUrl)
            Start-Sleep -Seconds 2
            Start-Process $targetUrl
        } -ArgumentList $url | Out-Null

        npm run preview -- --host 127.0.0.1 --port $Port --strictPort
    }
}
finally {
    Pop-Location
}
