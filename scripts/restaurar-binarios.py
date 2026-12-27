#!/usr/bin/env python3
"""Restaura os binários (GLB/PNG/WEBP) a partir dos arquivos .b64 do repo.

O envio inicial ao GitHub foi feito por um conector que só aceita arquivos de
texto (UTF-8), então cada binário foi guardado como base64 em `<nome>.b64`.
Rode uma vez depois de clonar:

    python3 scripts/restaurar-binarios.py

Isso recria o arquivo original ao lado de cada .b64. Os .b64 podem ser
apagados depois (e o ideal é substituí-los pelos binários reais num push
normal via git, quando possível).
"""
import base64
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main() -> int:
    restored = 0
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in {".git", "node_modules"}]
        for name in filenames:
            if not name.endswith(".b64"):
                continue
            src = os.path.join(dirpath, name)
            dst = src[: -len(".b64")]
            data = base64.b64decode(open(src, "rb").read())
            if os.path.exists(dst) and open(dst, "rb").read() == data:
                continue
            with open(dst, "wb") as fh:
                fh.write(data)
            restored += 1
            print("restaurado:", os.path.relpath(dst, ROOT))
    print(f"{restored} arquivo(s) restaurado(s).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
