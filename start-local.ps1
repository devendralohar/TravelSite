# Starts the local site: http://localhost:8888/trains.html
# - reads the API key from .env (create it from .env.example)
# - trusts the company TLS-inspection certificate if ~\.certs\zscaler-roots.pem exists
# - prefers IPv4 (IPv6 times out on some networks)
$pem = Join-Path $env:USERPROFILE '.certs\zscaler-roots.pem'
if (Test-Path $pem) { $env:NODE_EXTRA_CA_CERTS = $pem }
Set-Location $PSScriptRoot
node --dns-result-order=ipv4first dev-server.js
