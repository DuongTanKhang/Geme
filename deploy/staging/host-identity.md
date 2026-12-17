# GEME staging VPS — SSH identity

- Host: `103.252.123.8` (`gemetest`)
- SSH host-key type: ED25519
- Fingerprint: `SHA256:RwIGZd6tjslvgA0l6g/JuzOOnurkN9SrO6bfbEKgOJM`
- Verified against `/etc/ssh/ssh_host_ed25519_key.pub` from the VMon VPS Console on 2026-12-04.
- The same key was already recorded locally for `test.geme.vn`; it is now also pinned for `103.252.123.8` in the Windows user's `~/.ssh/known_hosts`.

To verify on the VPS Console:

```sh
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

If the fingerprint changes again, verify it in the VMon Console before changing `known_hosts` or connecting.
