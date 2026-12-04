$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $projectRoot '.env'
$probePath = Join-Path $PSScriptRoot 'check-supabase-connection.mjs'
$poolerHost = 'aws-1-us-west-2.pooler.supabase.com'
$poolerUser = 'postgres.rmmpadzgkuizshobvshl'

if (-not (Test-Path -LiteralPath $envPath)) {
  throw 'Le fichier .env est introuvable dans le dossier Markethub.'
}
if (-not (Test-Path -LiteralPath $probePath)) {
  throw 'Le vérificateur local de connexion est introuvable.'
}

$securePassword = Read-Host 'Mot de passe PostgreSQL MarketHub (saisie masquée, Ctrl+C pour annuler)' -AsSecureString
if ($securePassword.Length -eq 0) { throw 'Le mot de passe est vide; .env n’a pas été modifié.' }

$pointer = [IntPtr]::Zero
$plainPassword = $null
$connectionString = $null
try {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
  $plainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  $encodedPassword = [Uri]::EscapeDataString($plainPassword)
  $connectionString = "postgresql://${poolerUser}:${encodedPassword}@${poolerHost}:5432/postgres"

  $env:MARKETHUB_DATABASE_URL = $connectionString
  & node $probePath
  if ($LASTEXITCODE -ne 0) {
    throw 'Connexion refusée. Vérifie le mot de passe existant; .env n’a pas été modifié.'
  }

  $contents = [IO.File]::ReadAllText($envPath)
  $pattern = [regex]::new('(?m)^DATABASE_URL=.*$')
  if (-not $pattern.IsMatch($contents)) { throw 'La ligne DATABASE_URL est absente de .env; .env n’a pas été modifié.' }
  $updated = $pattern.Replace($contents, "DATABASE_URL=$connectionString", 1)
  [IO.File]::WriteAllText($envPath, $updated, [System.Text.UTF8Encoding]::new($false))
  Write-Host 'Connexion validée. DATABASE_URL a été enregistrée uniquement dans le fichier local .env.' -ForegroundColor Green
} finally {
  Remove-Item Env:MARKETHUB_DATABASE_URL -ErrorAction SilentlyContinue
  if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
  $plainPassword = $null
  $connectionString = $null
  if ($securePassword) { $securePassword.Dispose() }
}
