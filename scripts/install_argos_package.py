import sys

import argostranslate.package

if len(sys.argv) != 3:
    raise SystemExit("Usage: python scripts/install_argos_package.py <source-code> <target-code>")

source, target = sys.argv[1], sys.argv[2]
packages = argostranslate.package.get_available_packages()
package = next((p for p in packages if p.from_code == source and p.to_code == target), None)
if package is None:
    raise SystemExit(f"No direct Argos package found for {source} -> {target}. Check available packages.")
path = package.download()
argostranslate.package.install_from_path(path)
print(f"Installed {source} -> {target}")
