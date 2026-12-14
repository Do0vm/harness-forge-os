---
title: Virtual environment and install troubleshooting
owner: forge-copilot
updated: 2026-12-14
tags: troubleshooting, venv, pip, errors, windows, linux
---
# Troubleshooting virtual environments and installs

Work from the cheapest check to the most expensive. First find out WHICH Python is running, because most problems are "the package went into a different Python".

## Step 0 - which Python am I using?
```powershell
where.exe python; python -c "import sys; print(sys.executable); print(sys.prefix)"
```
```bash
which -a python python3; python -c "import sys; print(sys.executable, sys.prefix)"
```
If `sys.prefix` is not your venv folder, the venv is not active.

## "ModuleNotFoundError: No module named X" but you installed it
Cause: installed into a different interpreter. Fix: activate the venv, then `python -m pip install X` and run with the same `python`. In VS Code pick the interpreter with "Python: Select Interpreter" -> the one in .venv.

## PowerShell: "Activate.ps1 cannot be loaded because running scripts is disabled"
`Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` then activate again. This affects only the current window.

## Windows: typing python opens the Microsoft Store / "Python was not found"
Settings -> Apps -> Advanced app settings -> App execution aliases -> turn off python.exe and python3.exe; or use the launcher `py`.

## Linux: "error: externally-managed-environment"
The system Python is protected (PEP 668). Do not use `--break-system-packages`. Make a venv (`python3 -m venv venv && . venv/bin/activate`) and install there.

## "source: not found" or "venv/bin/activate: No such file"
`source` is a bash command; in plain sh use `. venv/bin/activate`. On Windows the folder is `Scripts`, not `bin`. Check the venv was really created: `ls venv` / `dir .venv`.

## "ensurepip is not available" when creating a venv (Debian/Ubuntu)
`sudo apt install python3-venv` (match the version, e.g. python3.12-venv), then recreate the venv.

## Build errors: "Microsoft Visual C++ 14.0 or greater is required", "Failed building wheel"
Usually there is no prebuilt wheel for your Python version (very new versions such as 3.14 often lack wheels for a while). Fix: create the venv with a supported version (`py -3.12 -m venv .venv`), or upgrade pip first (`python -m pip install -U pip`) so it can find newer wheels.

## Disk full / "No space left on device" / install dies on C:
Install with `--no-cache-dir`, run `python -m pip cache purge`, point TEMP/TMP and HF_HOME at another drive, and keep venvs on the bigger drive.

## pip SSL / proxy / timeout errors
Check the clock and the network first. Behind a company proxy: `python -m pip install --proxy http://user@proxy:port X`. Retry with `--timeout 60`. Never disable certificate checks permanently.

## Permission denied when installing
Do not use `sudo pip`. Use a venv. Outside a venv, `python -m pip install --user X`.

## Version conflicts ("ResolutionImpossible", "X requires Y<2 but you have Y 2.1")
`python -m pip check` lists them. The clean fix is a fresh venv and installing the top-level packages together in one command so pip resolves them at once. Pin what works in requirements.txt.

## Heavy ML installs (torch pulled in by sentence-transformers)
CPU-only torch is much smaller:
`python -m pip install torch --index-url https://download.pytorch.org/whl/cpu` then install sentence-transformers.

## sentence-transformers hangs or fails on first run
The first call downloads the model (all-MiniLM-L6-v2, ~90 MB) from Hugging Face. It needs internet; set `HF_HOME` to choose where it is cached. Offline lab: download once, then set `HF_HUB_OFFLINE=1`.

## ChromaDB: "Your system has an unsupported version of sqlite3. Chroma requires sqlite3 >= 3.35.0"
Older Linux images ship an old sqlite. Chroma's documented workaround: `pip install pysqlite3-binary`, then at the very top of your script, before importing chromadb:
```python
__import__('pysqlite3'); import sys; sys.modules['sqlite3'] = sys.modules.pop('pysqlite3')
```

## Port already in use (Flask, the Forge, any server)
```powershell
Get-NetTCPConnection -LocalPort 5252 -State Listen | Select-Object OwningProcess
Get-Process -Id <pid>      # look before you stop anything
```
```bash
ss -ltnp | grep 5252       # or: lsof -i :5252
```
Stop only a process you started, or pick another port.

## Server runs but the browser cannot reach it (labs, Docker, VMs)
Inside a VM/container the app must listen on all interfaces: `app.run(host="0.0.0.0", port=5252)`; and the port must be forwarded or exposed (`docker run -p 5252:5252`).

## Ollama problems
- "connection refused" on localhost:11434: start the Ollama app or `ollama serve`.
- `ollama list` shows models; `ollama pull qwen3:8b` downloads one.
- Tool calling works best with qwen3 / qwen2.5 / llama3.1 class models; very small models often ignore tools.
- Slow first answer = the model is loading into memory; RAM is the usual limit.

## Claude SDK problems
- "No module named anthropic": `python -m pip install anthropic` in the environment you run (this Forge loads it from E:\agent-forge\pylib).
- "Could not resolve authentication method": no credential. Sign in with `ant auth login` (Anthropic CLI) or set ANTHROPIC_API_KEY.
- "credit balance is too low": the Console organization needs credits; signing in again does not help.
- 401 with ANTHROPIC_API_KEY set: the key is wrong or revoked; an exported key overrides a sign-in.
