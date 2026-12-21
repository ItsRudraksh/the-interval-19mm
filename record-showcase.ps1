#Requires -Version 7.0
<#
.SYNOPSIS
    Records "The Interval" (WebGPU) at locked 1920x1080 60fps on Windows 11 (RTX 3050 NVENC)
    using OBS Studio (C:\Apps\obs-studio\bin\64bit\obs64.exe) or optional FFmpeg NVENC fallback.

.EXAMPLE
    pwsh -File .\record-showcase.ps1
    pwsh -File .\record-showcase.ps1 -SetupObsProfile
    pwsh -File .\record-showcase.ps1 -UseFfmpeg -DurationSeconds 65
#>
[CmdletBinding()]
param(
    [string]$ObsDir          = 'C:\Apps\obs-studio\bin\64bit',
    [int]$Port               = 4173,
    [string]$ProfileName     = 'TheInterval-1080p60-NVENC',
    [string]$OutputDir       = (Join-Path $HOME 'Videos\TheInterval'),
    [switch]$SetupObsProfile,
    [switch]$UseFfmpeg,
    [int]$DurationSeconds    = 0
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$ProjectRoot = $PSScriptRoot
if (-not $ProjectRoot) { $ProjectRoot = (Get-Location).Path }

New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null

function Ensure-DistBuild {
    $distIndex = Join-Path $ProjectRoot 'dist\index.html'
    if (-not (Test-Path $distIndex)) {
        Write-Host '[1/5] dist/ not found — running npm run build...' -ForegroundColor Cyan
        Push-Location $ProjectRoot
        try {
            npm run build
            if ($LASTEXITCODE -ne 0) { throw 'npm run build failed.' }
        } finally {
            Pop-Location
        }
    } else {
        Write-Host '[1/5] Using existing production dist/ build.' -ForegroundColor Green
    }
}

function Find-BrowserPath {
    $candidates = @(
        'C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe',
        (Join-Path $env:LOCALAPPDATA 'BraveSoftware\Brave-Browser\Application\brave.exe'),
        'C:\Program Files\Google\Chrome\Application\chrome.exe',
        (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe'),
        'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
    )
    foreach ($p in $candidates) {
        if ($p -and (Test-Path $p)) { return $p }
    }
    throw 'No Chromium-based WebGPU browser (Brave, Chrome, or Edge) found.'
}

function Ensure-ObsNvencProfile {
    param([string]$Name, [string]$OutPath)

    $obsProfileDir = Join-Path $env:APPDATA "obs-studio\basic\profiles\$Name"
    $basicIni      = Join-Path $obsProfileDir 'basic.ini'
    $recEncJson    = Join-Path $obsProfileDir 'recordEncoder.json'

    if ((Test-Path $basicIni) -and (-not $SetupObsProfile)) {
        Write-Host "[2/5] Using existing OBS profile '$Name'." -ForegroundColor Green
        return
    }

    New-Item -ItemType Directory -Path $obsProfileDir -Force | Out-Null
    $escapedOut = $OutPath.Replace('\', '/')

    $iniContent = @"
[General]
Name=$Name

[Video]
BaseCX=1920
BaseCY=1080
OutputCX=1920
OutputCY=1080
FPSType=0
FPSCommon=60
ScaleType=lanczos
ColorFormat=NV12
ColorSpace=709
ColorRange=Full

[Output]
Mode=Advanced

[AdvOut]
TrackIndex=1
RecType=Standard
RecFilePath=$escapedOut
RecFormat2=mkv
RecEncoder=obs_nvenc_h264_tex
RecTracks=1
RecAudioEncoder=ffmpeg_aac
Track1Bitrate=320
Track1Name=DesktopAudio

[Audio]
SampleRate=48000
ChannelSetup=Stereo

[SimpleOutput]
FilePath=$escapedOut
RecQuality=HQ
RecFormat2=mkv
RecEncoder=nvenc
"@

    $encJson = @{
        rate_control = 'CQP'
        cqp          = 16
        keyint_sec   = 2
        preset2      = 'p5'
        multipass    = 'qres'
        profile      = 'high'
        lookahead    = $true
        psycho_aq    = $true
        bf           = 2
    } | ConvertTo-Json -Depth 4

    Set-Content -Path $basicIni -Value $iniContent -Encoding UTF8
    Set-Content -Path $recEncJson -Value $encJson -Encoding UTF8
    Write-Host "[2/5] Wrote 1080p60 NVENC (CQP 16) OBS profile -> $obsProfileDir" -ForegroundColor Green
    Write-Host "      Tip: In OBS -> Settings -> Advanced -> Recording, enable 'Automatically remux to mp4'." -ForegroundColor DarkGray
}

function Wait-ServerReady {
    param([string]$Url, [int]$TimeoutSec = 25)
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        try {
            $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
            if ($resp.StatusCode -eq 200) { return }
        } catch { }
        Start-Sleep -Milliseconds 300
    }
    throw "Preview server did not become ready at $Url within ${TimeoutSec}s."
}

$serverProc = $null
$browserProc = $null
$obsProc = $null

try {
    Ensure-DistBuild

    $url = "http://127.0.0.1:$Port"
    Write-Host "[3/5] Starting local Vite preview server at $url ..." -ForegroundColor Cyan
    $serverProc = Start-Process -FilePath 'cmd.exe' `
        -ArgumentList "/c npx vite preview --host 127.0.0.1 --port $Port --strictPort" `
        -WorkingDirectory $ProjectRoot `
        -WindowStyle Hidden `
        -PassThru

    Wait-ServerReady -Url $url
    Write-Host "      Server ready at $url" -ForegroundColor Green

    $browserPath = Find-BrowserPath
    Write-Host "[4/5] Launching borderless 1920x1080 WebGPU window ($browserPath)..." -ForegroundColor Cyan
    $browserArgs = @(
        "--app=$url",
        '--start-fullscreen',
        '--window-size=1920,1080',
        '--window-position=0,0',
        '--autoplay-policy=no-user-gesture-required',
        '--disable-features=CalculateNativeWinOcclusion'
    )
    $browserProc = Start-Process -FilePath $browserPath -ArgumentList $browserArgs -PassThru
    Start-Sleep -Seconds 2

    if ($UseFfmpeg) {
        if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
            throw 'ffmpeg not found in PATH. Install ffmpeg or omit -UseFfmpeg to use OBS.'
        }
        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $outFile = Join-Path $OutputDir "the-interval-1080p60-$stamp.mp4"
        Write-Host "[5/5] Recording 1920x1080 @ 60fps via FFmpeg NVENC -> $outFile" -ForegroundColor Yellow

        $ffArgs = @(
            '-y',
            '-f', 'gdigrab',
            '-framerate', '60',
            '-offset_x', '0',
            '-offset_y', '0',
            '-video_size', '1920x1080',
            '-draw_mouse', '0',
            '-i', 'desktop',
            '-c:v', 'h264_nvenc',
            '-preset', 'p5',
            '-rc', 'vbr',
            '-cq', '16',
            '-pix_fmt', 'yuv420p',
            '-movflags', '+faststart'
        )
        if ($DurationSeconds -gt 0) {
            $ffArgs += @('-t', "$DurationSeconds")
        }
        $ffArgs += $outFile
        Write-Host '      Press Q in this terminal to stop FFmpeg cleanly.' -ForegroundColor Cyan
        & ffmpeg @ffArgs
    } else {
        $obsExe = Join-Path $ObsDir 'obs64.exe'
        if (-not (Test-Path $obsExe)) {
            throw "OBS executable not found at '$obsExe'. Check -ObsDir."
        }

        Ensure-ObsNvencProfile -Name $ProfileName -OutPath $OutputDir

        Write-Host "[5/5] Launching OBS Studio (NVENC 1080p 60fps) from $ObsDir ..." -ForegroundColor Yellow
        Write-Host ''
        Write-Host '  SHOWCASE RECORDING CUES (Optimal Viral Cut):' -ForegroundColor Magenta
        Write-Host '   - 00:00 - 00:05 : Hold hands off scroll — let the 4.5s particle coalescence land.' -ForegroundColor White
        Write-Host '   - 00:05 - 00:55 : Smooth, unhurried scroll across all 9 beats (click Audio ON if desired).' -ForegroundColor White
        Write-Host '   - Beat 07       : Pause 1.5s on the head-on 19 mm seam.' -ForegroundColor White
        Write-Host '   - 00:55 - 01:05 : Return to Frame 1 + tap lenses 01 -> 04.' -ForegroundColor White
        Write-Host ''

        # OBS MUST be launched with WorkingDirectory = C:\Apps\obs-studio\bin\64bit so it locates data/obs-studio
        $obsArgs = @(
            '--profile', "`"$ProfileName`"",
            '--minimize-to-tray',
            '--startrecording',
            '--disable-updater'
        )
        $obsProc = Start-Process -FilePath $obsExe -ArgumentList $obsArgs -WorkingDirectory $ObsDir -PassThru

        if ($DurationSeconds -gt 0) {
            Write-Host "Recording for $DurationSeconds seconds..." -ForegroundColor Green
            Start-Sleep -Seconds $DurationSeconds
        } else {
            Read-Host 'Recording active in OBS. Press [ENTER] here when finished to stop OBS and clean up'
        }

        if ($obsProc -and (-not $obsProc.HasExited)) {
            Write-Host 'Closing OBS cleanly so the recording finalizes...' -ForegroundColor Cyan
            $null = $obsProc.CloseMainWindow()
            if (-not $obsProc.WaitForExit(15000)) {
                Write-Warning 'OBS is still finalizing or minimized to tray. Stop recording from the OBS tray icon to finish writing the file.'
            }
        }
    }

    Write-Host "Done! Recordings saved to: $OutputDir" -ForegroundColor Green
} finally {
    if ($serverProc -and (-not $serverProc.HasExited)) {
        Write-Host 'Stopping local preview server...' -ForegroundColor DarkGray
        Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue
    }
}
