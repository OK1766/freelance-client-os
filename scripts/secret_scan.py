#!/usr/bin/env python3
"""Fail if the tree looks like it contains secrets. Public Stripe checkout URLs are allowed."""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKIP_DIR = {".git", "deploy", "__pycache__", "node_modules"}
# Patterns that must never be committed.
FORBIDDEN = [
    (r"sk_live_[A-Za-z0-9]{16,}", "Stripe live secret key"),
    (r"sk_test_[A-Za-z0-9]{16,}", "Stripe test secret key"),
    (r"rk_live_[A-Za-z0-9]{16,}", "Stripe restricted key"),
    (r"whsec_[A-Za-z0-9]{16,}", "Stripe webhook secret"),
    (r"re_[A-Za-z0-9]{20,}", "Resend API key"),
    (r"-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----", "private key"),
    (r"AKIA[0-9A-Z]{16}", "AWS access key"),
    (r"ghp_[A-Za-z0-9]{20,}", "GitHub token"),
    (r"gho_[A-Za-z0-9]{20,}", "GitHub token"),
    (
        r"(?i)smtp_pass(?:word)?\s*[:=]\s*['\"][^'\"]+['\"]",
        "hard-coded SMTP password",
    ),
    (
        r"(?i)(api_key|secret|token|password)\s*=\s*['\"][A-Za-z0-9_\-]{16,}['\"]",
        "hard-coded secret assignment",
    ),
]


def main():
    hits = []
    for p in ROOT.rglob("*"):
        if not p.is_file():
            continue
        if any(part in SKIP_DIR for part in p.parts):
            continue
        if p.suffix in {".png", ".jpg", ".jpeg", ".webp", ".ico", ".woff", ".woff2", ".xlsx"}:
            continue
        try:
            text = p.read_text(encoding="utf-8")
        except Exception:
            continue
        rel = p.relative_to(ROOT).as_posix()
        for pat, label in FORBIDDEN:
            if re.search(pat, text):
                hits.append(f"{rel}: {label}")
    if hits:
        print("SECRET SCAN FAILED:")
        for h in hits:
            print(" -", h)
        return 1
    print("SECRET SCAN OK: no forbidden secret patterns in", ROOT)
    return 0


if __name__ == "__main__":
    sys.exit(main())