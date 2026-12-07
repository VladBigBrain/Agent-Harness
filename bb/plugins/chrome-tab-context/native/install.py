"""Register this extension's local, read-only messaging host for Chrome on macOS."""
import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import tempfile

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / "chrome/manifest.json").read_text())
digest = hashlib.sha256(base64.b64decode(manifest["key"])).hexdigest()[:32]
extension_id = digest.translate(str.maketrans("0123456789abcdef", "abcdefghijklmnop"))
base = Path.home() / "Library/Application Support"
host = base / "BB Chrome Tab Context/relay"
registration = base / "Google/Chrome/NativeMessagingHosts/app.bb.chrome_tab_context.json"
node = shutil.which("node")
if not node:
    raise SystemExit("Node.js is required")

def install(file, content, mode):
    file.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=file.parent, delete=False, mode="w") as tmp:
        tmp.write(content)
    os.chmod(tmp.name, mode)
    os.replace(tmp.name, file)

install(host, f"#!{node}\n" + (root / "native/relay.cjs").read_text(), 0o700)
extension = host.parent / "chrome"
for asset in sorted((root / "chrome").iterdir()):
    if asset.is_file():
        install(extension / asset.name, asset.read_text(), 0o600)
install(registration, json.dumps({
    "name": "app.bb.chrome_tab_context", "description": "Chrome tab context for BB",
    "path": str(host), "type": "stdio",
    "allowed_origins": [f"chrome-extension://{extension_id}/"]
}, indent=2), 0o600)
print(f"Registered Chrome Tab Context ({extension_id})")
