---
title: Python virtual environments - command cheat sheet
owner: forge-copilot
updated: 2026-12-14
tags: venv, python, uv, conda, powershell, bash, commands
---
# Python virtual environments - command cheat sheet

A virtual environment (venv) is a private folder with its own Python and its own installed packages, so one project's packages never clash with another's or with the system Python.

## Create and activate - Windows PowerShell
```powershell
py -0p                          # list the Python versions installed (Windows py launcher)
py -3.12 -m venv .venv          # create .venv with a specific version
python -m venv .venv            # or with the default python
.\.venv\Scripts\Activate.ps1    # activate (prompt shows (.venv))
python -c "import sys; print(sys.prefix)"   # check: should print ...\.venv
deactivate                      # leave the venv
```
If PowerShell says "running scripts is disabled on this system", allow scripts for this window only:
```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
```
or permanently for your user: `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`.

## Create and activate - Windows cmd.exe
```bat
python -m venv .venv
.venv\Scripts\activate.bat
```

## Create and activate - Linux, macOS, WSL, lab VMs (bash/zsh)
```bash
python3 -m venv venv
source venv/bin/activate        # in plain sh use:  . venv/bin/activate
which python                    # check: .../venv/bin/python
deactivate
```
On Debian/Ubuntu, if venv creation fails with "ensurepip is not available": `sudo apt install python3-venv` (or `python3.12-venv` for that exact version).

## Install, record and reproduce packages
```bash
python -m pip install --upgrade pip
python -m pip install chromadb sentence-transformers flask
python -m pip freeze > requirements.txt     # record exact versions
python -m pip install -r requirements.txt   # rebuild the same environment elsewhere
python -m pip list                          # what is installed in THIS environment
python -m pip check                         # report broken or conflicting dependencies
python -m pip show chromadb                 # version + install location of one package
```
Always prefer `python -m pip` over bare `pip`: it guarantees pip installs into the Python you are actually running.

## Delete or rebuild a venv
A venv is disposable. Deactivate it, delete the folder, create it again and reinstall from requirements.txt.
```powershell
deactivate; Remove-Item -Recurse -Force .venv      # PowerShell
```
```bash
deactivate; rm -rf venv                             # bash - check the path before pressing Enter
```

## uv (fast pip + venv replacement)
```bash
pip install uv                 # or the official installer from docs.astral.sh/uv
uv venv                        # creates .venv
uv pip install chromadb flask  # installs into .venv (activate it first, or uv finds .venv in the folder)
uv pip install -r requirements.txt
uv run python app.py           # run inside the project environment without activating
```
If `uv` is "command not found" right after `pip install uv`, run it as `python -m uv ...` or open a new shell so PATH updates.

## conda / mamba
```bash
conda create -n rag python=3.11 -y
conda activate rag
conda env list
conda deactivate
conda env remove -n rag
```
Do not mix `conda install` and `pip install` for the same package; install conda packages first, pip ones last.

## Install packages into a folder (no venv) - used by this Forge for the Claude SDK
```powershell
python -m pip install --no-cache-dir --target E:\some\folder anthropic
$env:PYTHONPATH = "E:\some\folder"      # make Python find it in this window
```

## Keep the C: drive free while installing
```powershell
$env:TEMP = "E:\tmp"; $env:TMP = "E:\tmp"          # build/unpack on E:
python -m pip install --no-cache-dir <package>      # skip the pip cache
python -m pip cache dir                             # where the cache is
python -m pip cache purge                           # empty it
$env:HF_HOME = "E:\hf-cache"                         # Hugging Face / sentence-transformers model downloads
```

## Docker as an isolated environment
```bash
docker run --rm -it -v "$PWD":/app -w /app python:3.12-slim bash
# inside: python -m venv venv && . venv/bin/activate && pip install -r requirements.txt
```

## Environment variables and secrets
Keep keys in a `.env` file next to the project (never in code or prompts) and add `.env` to `.gitignore`.
```powershell
$env:ANTHROPIC_API_KEY = "..."       # this PowerShell window only
```
```bash
export ANTHROPIC_API_KEY=...         # this shell only
```
