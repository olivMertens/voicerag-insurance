$venvPythonPath = "./.venv/scripts/python.exe"
if (Test-Path -Path "/usr") {
  # fallback to Linux venv path
  $venvPythonPath = "./.venv/bin/python"
}

# Define the path to the Python script
$pythonScriptPath = "app/backend/setup_intvect.py"

# The script logs emoji; force UTF-8 so a Windows console code page does not crash it
$env:PYTHONUTF8 = "1"
$env:PYTHONIOENCODING = "utf-8"

$process = Start-Process -FilePath $venvPythonPath -ArgumentList $pythonScriptPath -Wait -NoNewWindow -PassThru
exit $process.ExitCode