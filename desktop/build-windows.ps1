param(
    [string]$Destination,
    [string]$Python = 'python',
    [switch]$SkipCopy
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$obj = Join-Path $PSScriptRoot 'obj/windows'
$output = Join-Path $root 'dist/win-x64'
$service = Join-Path $obj 'service-dist/transcript-service'
New-Item -ItemType Directory -Force -Path $obj | Out-Null

$venv = Join-Path $obj 'venv'
$buildPython = Join-Path $venv 'Scripts/python.exe'
if (!(Test-Path -LiteralPath $buildPython)) {
    & $Python -m venv $venv
    if ($LASTEXITCODE) { throw 'Could not create the Python environment.' }
}
& $buildPython -m pip install --disable-pip-version-check -r "$root/requirements.txt" 'pyinstaller>=6,<7'
if ($LASTEXITCODE) { throw 'Could not install build dependencies.' }
& $buildPython -m PyInstaller --noconfirm --onedir --name transcript-service --paths $root `
    --add-data "${root}/static:static" --collect-submodules uvicorn --recursive-copy-metadata uvicorn `
    --distpath "$obj/service-dist" --workpath "$obj/freeze" --specpath $obj "$PSScriptRoot/service.py"
if ($LASTEXITCODE) { throw 'Could not build the subtitle service.' }

$plist = [xml](Get-Content "$PSScriptRoot/Mac/Info.plist" -Raw)
$version = $plist.SelectSingleNode("//key[.='CFBundleShortVersionString']/following-sibling::string[1]").InnerText
dotnet publish "$PSScriptRoot/TubeTranscript.csproj" -c Release -r win-x64 --self-contained true `
    -p:PublishSingleFile=true -p:IncludeAllContentForSelfExtract=true -p:EnableCompressionInSingleFile=true `
    -p:DebugType=None "-p:Version=$version" "-p:WindowsServiceDir=$service" -o $output
if ($LASTEXITCODE) { throw 'Could not publish the desktop app.' }
$exe = Join-Path $output 'TubeTranscript.exe'
Write-Output $exe
if ($SkipCopy) { return }
if (!$Destination) {
    $Destination = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Vibe Coding'
    if (!(Test-Path -LiteralPath $Destination -PathType Container)) { return }
}

$target = Join-Path $Destination 'TubeTranscript.exe'
$stage = Join-Path $Destination ("TubeTranscript-" + [guid]::NewGuid() + ".tmp")
try {
    [IO.File]::Copy($exe, $stage)
    if ((Get-FileHash -LiteralPath $exe).Hash -ne (Get-FileHash -LiteralPath $stage).Hash) {
        throw 'The staged executable failed verification.'
    }
    if (Test-Path -LiteralPath $target) {
        $backup = Join-Path $Destination ("TubeTranscript-" + [guid]::NewGuid() + ".bak")
        [IO.File]::Replace($stage, $target, $backup)
        # An older running instance may keep its backup locked until the window closes.
        Remove-Item -LiteralPath $backup -ErrorAction SilentlyContinue
    } else {
        [IO.File]::Move($stage, $target)
    }
    Write-Output $target
} finally {
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage }
}
