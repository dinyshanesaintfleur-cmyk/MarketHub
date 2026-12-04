$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$projectRoot = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $projectRoot '.env'
$probePath = Join-Path $PSScriptRoot 'check-supabase-connection.mjs'
$poolerHost = 'aws-1-us-west-2.pooler.supabase.com'
$poolerUser = 'postgres.rmmpadzgkuizshobvshl'

if (-not (Test-Path -LiteralPath $envPath)) { throw 'Le fichier .env est introuvable.' }
if (-not (Test-Path -LiteralPath $probePath)) { throw 'Le vérificateur de connexion est introuvable.' }

$form = New-Object System.Windows.Forms.Form
$form.Text = 'Connexion Supabase - MarketHub'
$form.StartPosition = 'CenterScreen'
$form.Size = New-Object System.Drawing.Size(520, 270)
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.MinimizeBox = $true
$form.TopMost = $true

$instructions = New-Object System.Windows.Forms.Label
$instructions.Location = New-Object System.Drawing.Point(20, 20)
$instructions.Size = New-Object System.Drawing.Size(465, 48)
$instructions.Text = 'Saisis le mot de passe PostgreSQL que tu viens de choisir dans Supabase. Il ne sera pas affiché. Cette fenêtre ne réinitialise pas le mot de passe.'

$passwordBox = New-Object System.Windows.Forms.TextBox
$passwordBox.Location = New-Object System.Drawing.Point(20, 78)
$passwordBox.Size = New-Object System.Drawing.Size(465, 28)
$passwordBox.UseSystemPasswordChar = $true
$passwordBox.TabIndex = 0

$saveButton = New-Object System.Windows.Forms.Button
$saveButton.Location = New-Object System.Drawing.Point(20, 120)
$saveButton.Size = New-Object System.Drawing.Size(190, 34)
$saveButton.Text = 'Tester et enregistrer'
$saveButton.TabIndex = 1

$cancelButton = New-Object System.Windows.Forms.Button
$cancelButton.Location = New-Object System.Drawing.Point(220, 120)
$cancelButton.Size = New-Object System.Drawing.Size(95, 34)
$cancelButton.Text = 'Fermer'
$cancelButton.TabIndex = 2
$cancelButton.Add_Click({ $form.Close() })

$status = New-Object System.Windows.Forms.Label
$status.Location = New-Object System.Drawing.Point(20, 170)
$status.Size = New-Object System.Drawing.Size(465, 48)
$status.Text = 'Le fichier .env sera modifié uniquement après une connexion PostgreSQL réussie.'

$saveButton.Add_Click({
  $plainPassword = $passwordBox.Text
  if ([string]::IsNullOrWhiteSpace($plainPassword)) {
    $status.Text = 'Saisis le mot de passe PostgreSQL.'
    return
  }

  $saveButton.Enabled = $false
  $cancelButton.Enabled = $false
  $status.Text = 'Test de la connexion chiffrée en cours...'
  $form.Refresh()
  $connectionString = $null
  try {
    $encodedPassword = [Uri]::EscapeDataString($plainPassword)
    $connectionString = "postgresql://${poolerUser}:${encodedPassword}@${poolerHost}:5432/postgres"
    $env:MARKETHUB_DATABASE_URL = $connectionString
    $output = @(& node $probePath 2>&1)
    $exitCode = $LASTEXITCODE

    if ($exitCode -ne 0) {
      $status.Text = (($output | ForEach-Object { $_.ToString() }) -join ' ').Trim()
      if (-not $status.Text) { $status.Text = 'Connexion refusée; le fichier .env n’a pas été modifié.' }
      return
    }

    $contents = [IO.File]::ReadAllText($envPath)
    $pattern = [regex]::new('(?m)^DATABASE_URL=.*$')
    if (-not $pattern.IsMatch($contents)) { throw 'La ligne DATABASE_URL est absente de .env.' }
    $updated = $pattern.Replace($contents, "DATABASE_URL=$connectionString", 1)
    [IO.File]::WriteAllText($envPath, $updated, [System.Text.UTF8Encoding]::new($false))
    $status.Text = 'Connexion PostgreSQL validée. DATABASE_URL est enregistrée localement; le mot de passe a été effacé de cette fenêtre.'
    $passwordBox.Clear()
  } catch {
    $status.Text = "Échec local : $($_.Exception.GetType().Name). Le fichier .env n’a pas été modifié."
  } finally {
    Remove-Item Env:MARKETHUB_DATABASE_URL -ErrorAction SilentlyContinue
    $plainPassword = $null
    $connectionString = $null
    $passwordBox.Clear()
    $saveButton.Enabled = $true
    $cancelButton.Enabled = $true
  }
})

$form.Controls.AddRange(@($instructions, $passwordBox, $saveButton, $cancelButton, $status))
$form.AcceptButton = $saveButton
$form.CancelButton = $cancelButton
$form.Add_Shown({ $passwordBox.Focus() })
[void]$form.ShowDialog()
