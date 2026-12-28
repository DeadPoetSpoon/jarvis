$ErrorActionPreference = 'Stop'
$agent = Get-Service ssh-agent
if ($agent.Status -ne 'Running') {
    Start-Process -FilePath powershell.exe -WindowStyle Hidden -Verb RunAs -Wait -ArgumentList '-NoProfile -Command "Set-Service -Name ssh-agent -StartupType Automatic; Start-Service -Name ssh-agent"'
    if ((Get-Service ssh-agent).Status -ne 'Running') { throw 'Unable to enable Windows ssh-agent' }
}
$key = Join-Path $HOME '.ssh\jarvis_pi_ed25519'
$config = Join-Path $HOME '.ssh\config'
if (!(Test-Path -LiteralPath $key)) {
    Write-Host 'Choose a non-empty passphrase for this maintenance key.'
    ssh-keygen -t ed25519 -f $key -C jarvis-maintenance
    if ($LASTEXITCODE) { throw 'Key creation failed' }
}
if (!(ssh-add -L | Select-String -SimpleMatch (Get-Content "$key.pub").Split(" ")[1])) { ssh-add $key }
if ($LASTEXITCODE) { throw 'Failed to load key' }
$pub = (Get-Content -LiteralPath "$key.pub" -Raw).Trim()
if ($pub -notmatch '^ssh-ed25519 [a-zA-Z0-9+/=]+ jarvis-maintenance$') { throw 'Unexpected public key' }
ssh -o StrictHostKeyChecking=yes spoon@raspberrypi "umask 077; mkdir -p ~/.ssh && cd ~/.ssh && touch authorized_keys && chmod 700 . && chmod 600 authorized_keys && (grep -qxF '$pub' authorized_keys || printf '\n%s\n' '$pub' >> authorized_keys)"
if ($LASTEXITCODE) { throw 'Public key installation failed' }
if (!(Test-Path -LiteralPath $config) -or !(Select-String -LiteralPath $config -Pattern '^\s*Host\s+jarvis-pi\s*$')) {
    [IO.File]::AppendAllText($config, @"

Host jarvis-pi
    HostName raspberrypi
    User spoon
    IdentityFile ~/.ssh/jarvis_pi_ed25519
    IdentitiesOnly yes
    StrictHostKeyChecking yes

"@, [Text.UTF8Encoding]::new($false))
}
ssh -o BatchMode=yes jarvis-pi 'hostname; uname -m; docker --version'
if ($LASTEXITCODE) { throw 'Check your SSH config and Docker installation' }
