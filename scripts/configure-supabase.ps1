param([string]$ProjectRef)

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $projectRoot '.env'
$probePath = Join-Path $PSScriptRoot 'check-supabase-connection.mjs'

if (-not (Test-Path -LiteralPath $envPath)) {
  throw 'Le fichier .env est introuvable dans le dossier Rinivo.'
}
if (-not (Test-Path -LiteralPath $probePath)) {
  throw 'Le vérificateur local de connexion est introuvable.'
}

if (-not $ProjectRef) { $ProjectRef = Read-Host 'Référence du projet Supabase (20 caractères, visible dans son URL)' }
$ProjectRef = $ProjectRef.Trim().ToLowerInvariant()
if ($ProjectRef -notmatch '^[a-z0-9]{20}$') {
  throw 'Référence refusée : saisis la référence de 20 caractères affichée dans Supabase.'
}

$secureConnectionString = Read-Host 'URI PostgreSQL complète du Session Pooler (saisie masquée; ne la colle pas dans le chat)' -AsSecureString
if ($secureConnectionString.Length -eq 0) { throw "L'URI est vide; .env n'a pas été modifié." }

$pointer = [IntPtr]::Zero
$connectionString = $null
try {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureConnectionString)
  $connectionString = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  $env:RINIVO_DATABASE_URL = $connectionString
  $env:RINIVO_SUPABASE_PROJECT_REF = $ProjectRef
  & node $probePath
  if ($LASTEXITCODE -ne 0) {
    throw "Connexion refusée ou référence différente. .env n'a pas été modifié."
  }

  $contents = [IO.File]::ReadAllText($envPath)
  foreach ($entry in @(@('DATABASE_URL', $connectionString), @('RINIVO_SUPABASE_PROJECT_REF', $ProjectRef))) {
    $key = $entry[0]
    $value = $entry[1]
    $pattern = [regex]::new("(?m)^$key=.*$")
    $evaluator = [System.Text.RegularExpressions.MatchEvaluator]{ param($match) "$key=$value" }
    if ($pattern.IsMatch($contents)) {
      $contents = $pattern.Replace($contents, $evaluator, 1)
    } else {
      $contents = $contents.TrimEnd() + "`n$key=$value`n"
    }
  }
  [IO.File]::WriteAllText($envPath, $contents, [System.Text.UTF8Encoding]::new($false))
  Write-Host "Connexion validée. DATABASE_URL et la référence ont été enregistrées uniquement dans le .env local." -ForegroundColor Green
} finally {
  Remove-Item Env:RINIVO_DATABASE_URL -ErrorAction SilentlyContinue
  Remove-Item Env:RINIVO_SUPABASE_PROJECT_REF -ErrorAction SilentlyContinue
  if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
  $connectionString = $null
  if ($secureConnectionString) { $secureConnectionString.Dispose() }
}
