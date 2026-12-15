"""Desa Masaran — Kependudukan data collection app.

Start:  python run.py            (localhost:8000)
LAN:    python run.py --lan      (0.0.0.0:8000)
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def main() -> None:
    import uvicorn

    lan = "--lan" in sys.argv
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0" if lan else "127.0.0.1",
        port=8000,
        app_dir=str(HERE),
    )


if __name__ == "__main__":
    main()