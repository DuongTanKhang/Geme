# Registration confirmation email — 2026-12-04

## Change

- Rebuilt the registration OTP email to match the approved GEME mockup: emerald top bar, GEME wordmark, confirmation badge, OTP panel, expiry line, security notice, sign-off, and support footer.
- Updated the plain-text alternative to carry the same content structure.
- OTP, recipient name, expiry duration, support address, and year remain dynamic; the sender and SMTP settings were not changed.

## Staging deployment

- Target: Aegis on `test.geme.vn` / staging VPS.
- Before image: `sha256:ce5e1101563ef58189351af7e496d88262c37b97c70ec711a6dbaa392d56367d`.
- New image: `sha256:15fb3eabf2c611a9046d5f5f8f89d8e086ae638308e47d852e6df86211906f4a`.
- Verified backup and rollback: `/opt/geme-staging/backups/registration-email-template-20261204T034215Z`.
- Rollback command: `bash /opt/geme-staging/backups/registration-email-template-20261204T034215Z/rollback.sh`.
- Existing rollback backups were preserved until production is stable.

## Verification

- Local Aegis solution build: succeeded, 0 warnings and 0 errors.
- Staging Docker build: succeeded. Docker used its fallback builder because BuildKit/buildx is not installed.
- Aegis container: healthy; internal readiness endpoint HTTP 200.
- Staging API readiness: HTTP 200.
- No database migrations or data changes. No OTP test email was sent.
- Production was not updated.
