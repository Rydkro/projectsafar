$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Set-Location (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
$root = (Get-Location).Path
$cache = Join-Path $env:LOCALAPPDATA 'RydkroTest'
New-Item -ItemType Directory -Force $cache | Out-Null
function Get-RydkroFile($url,$name,$digest,$algo='SHA256') {
    $file = Join-Path $cache $name
    if (!(Test-Path $file) -or (Get-FileHash $file -Algorithm $algo).Hash -ne $digest) {
        Write-Host "Downloading $name"
        Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile "$file.part"
        if ((Get-FileHash "$file.part" -Algorithm $algo).Hash -ne $digest) {throw "Download verification failed for $name"}
        Move-Item "$file.part" $file -Force
    }
    return $file
}
function Test-RydkroPort([int]$port) {
    $c = New-Object Net.Sockets.TcpClient
    try {$c.Connect('127.0.0.1',$port);return $true} catch {return $false} finally {$c.Dispose()}
}
function Assert-RydkroExit($label) {
    if ($LASTEXITCODE -ne 0) {throw "$label failed. Check the output above."}
}
if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {throw 'This launcher requires Windows x64.'}
$nodeDir = "$cache\node-v22.16.0-win-x64"
if (!(Test-Path "$nodeDir\node.exe")) {
    $zip = Get-RydkroFile 'https://nodejs.org/dist/v22.16.0/node-v22.16.0-win-x64.zip' 'node.zip' '21c2d9735c80b8f86dab19305aa6a9f6f59bbc808f68de3eef09d5832e3bfbbd'
    Expand-Archive -Path $zip -DestinationPath $cache -Force
}
$env:Path = "$nodeDir;$env:Path"
if (!(Test-RydkroPort 8787)) {
    $dockerReady = $false
    if (Get-Command docker.exe -ErrorAction SilentlyContinue) {
        & docker.exe info --format '{{.OSType}}' | Out-Host
        $dockerReady = $LASTEXITCODE -eq 0
    }
    if ($dockerReady) {
        if (!(Test-Path '.env.local')) {Set-Content -Encoding ascii -Path .env.local -Value ('DEMO_PASSWORD='+[guid]::NewGuid().ToString('N'))}
        & docker.exe compose --env-file .env.local -f local/windows/compose.yaml up -d --build
        Assert-RydkroExit 'Database stack'
    } else {
        Write-Host 'Docker unavailable. Running temporary Rust WebAssembly sample data. MySQL and MongoDB require Docker Desktop.'
        Start-Process "$nodeDir\node.exe" -WorkingDirectory $root -ArgumentList 'local/windows/preview.mjs'
    }
}
for ($i=0;$i -lt 90 -and !(Test-RydkroPort 8787);$i++){Start-Sleep 1}
$api = 'http://127.0.0.1:8787'
$status = Invoke-RestMethod "$api/api/status" -TimeoutSec 8
if ($status.demo -ne $true) {throw 'Port 8787 does not serve a demo. Check your local services.'}
Start-Process $api
if ($status.temporary) {Write-Host 'Temporary data mode. Closing the Node window clears this test.'}
$sdk = $env:ANDROID_HOME
if (!$sdk) {$sdk="$env:LOCALAPPDATA\Android\Sdk"}
$env:ANDROID_HOME=$sdk
$env:ANDROID_SDK_ROOT=$sdk
$jbr="$env:ProgramFiles\Android\Android Studio\jbr"
if (Test-Path "$jbr\bin\java.exe") {$env:JAVA_HOME=$jbr}
if (!$env:JAVA_HOME -or !(Test-Path "$env:JAVA_HOME\bin\java.exe")) {
    $jdk=Get-ChildItem "$cache\jdk" -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
    if (!$jdk) {
        $release=(Invoke-RestMethod 'https://api.adoptium.net/v3/assets/latest/17/hotspot?architecture=x64&image_type=jdk&os=windows')[0].binary.package
        if (!$release.link.StartsWith('https://github.com/adoptium/')) {throw 'Check the Adoptium JDK download URL.'}
        $zip=Get-RydkroFile $release.link 'java.zip' $release.checksum
        Expand-Archive $zip -DestinationPath "$cache\jdk" -Force
        $jdk=Get-ChildItem "$cache\jdk" -Directory | Select-Object -First 1
    }
    $env:JAVA_HOME=$jdk.FullName
}
$tools="$sdk\cmdline-tools\latest"
if (!(Test-Path "$tools\bin\sdkmanager.bat")) {
    $tools="$sdk\cmdline-tools\rydkro12"
    if (!(Test-Path "$tools\bin\sdkmanager.bat")) {
        $zip=Get-RydkroFile 'https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip' 'android-tools.zip' '3d2917302740f476999a091bc5558837c7a863c5' 'SHA1'
        Expand-Archive $zip -DestinationPath "$cache\unpack" -Force
        New-Item -ItemType Directory -Force "$sdk\cmdline-tools" | Out-Null
        Move-Item "$cache\unpack\cmdline-tools" $tools
    }
}
$image='system-images;android-35;google_apis;x86_64'
$emulator="$sdk\emulator\emulator.exe"
$adb="$sdk\platform-tools\adb.exe"
$avd='Rydkro_API_35'
if (!(Test-Path $emulator) -or !(Test-Path $adb) -or !(Test-Path "$sdk\system-images\android-35\google_apis\x86_64\system.img")) {
    Write-Host 'Read and accept the Android SDK terms when prompted to proceed.'
    & "$tools\bin\sdkmanager.bat" "--sdk_root=$sdk" 'platform-tools' 'emulator' $image
    Assert-RydkroExit 'Android SDK installation'
}
if ((& $emulator -list-avds) -notcontains $avd) {
    'no' | & "$tools\bin\avdmanager.bat" create avd -n $avd -k $image -d pixel_6
    Assert-RydkroExit 'Creating Android device'
}
& $emulator -accel-check
if ($LASTEXITCODE -ne 0) {throw 'Enable CPU virtualization and Windows Hypervisor Platform, restart Windows and run again.'}
$env:Path="$sdk\platform-tools;$env:Path"
$serial="emulator-5580"
& $adb start-server
if (Test-RydkroPort 5580) {
    $name=& $adb -s $serial emu avd name
    if ($name -notcontains $avd) {throw 'Port 5580 is in use by another device.'}
} else {
    Start-Process $emulator -ArgumentList "-avd $avd -port 5580 -no-snapshot -no-boot-anim"
}
$apk=Get-RydkroFile 'https://github.com/expo/expo-go-releases/releases/download/Expo-Go-58.0.7/Expo-Go-58.0.7.apk' 'expo58.apk' '9bc02e54e7a5e55f8b1286dd0ee9dcfe184537343d55f1a290065f6d889b8e56'
Push-Location app
try {
    # Packages left from an older copy would not open in Expo Go 58
    if (!(Test-Path 'node_modules\expo\package.json') -or (Get-Content 'node_modules\expo\package.json' -Raw | ConvertFrom-Json).version -notlike '58.*') {
        & npm.cmd ci --no-audit --no-fund
        Assert-RydkroExit 'React Native dependencies'
    }
    $env:EXPO_PUBLIC_API_URL=$api
    if (Test-RydkroPort 8081) {throw 'Close the previous Metro window using port 8081 and run again.'}
    Start-Process "$nodeDir\node.exe" -WorkingDirectory "$root\app" -ArgumentList 'node_modules/expo/bin/cli start --offline --localhost --port 8081 --max-workers 2'
} finally {Pop-Location}
for ($i=0;$i -lt 150;$i++){
    Start-Sleep 2
    if (!((& $adb devices) -match "^$serial\s+device")) {continue}
    $boot=& $adb -s $serial shell getprop sys.boot_completed
    if ($boot -eq '1' -and (Test-RydkroPort 8081)) {break}
}
if ($boot -ne '1' -or !(Test-RydkroPort 8081)) {throw 'Emulator startup timed out. Check virtualization.'}
$name=& $adb -s $serial emu avd name
if ($name -notcontains $avd) {throw 'Unexpected virtual device.'}
& $adb -s $serial install -r $apk
Assert-RydkroExit 'Installing Expo Go'
foreach ($port in 8787,8081) {
    & $adb -s $serial reverse "tcp:$port" "tcp:$port"
    Assert-RydkroExit 'ADB forwarding'
}
& $adb -s $serial shell am start -a android.intent.action.VIEW -d exp://127.0.0.1:8081 host.exp.exponent
Assert-RydkroExit 'Opening Rydkro'
Write-Host 'Leave Metro running. Choose a sample account and enter the displayed test OTP.'
