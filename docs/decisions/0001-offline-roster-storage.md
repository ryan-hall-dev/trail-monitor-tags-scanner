# 0001: Offline roster storage
Date: 2026-12-15 · Status: proposed

**Context:** The app caches the club roster (rider names and emergency phones) for offline scans. It must be encrypted at rest and wiped on expiry, revocation or deactivation. SecureStore values are limited to about 2 KB on iOS.

**Decision:**
- Store the roster and today's history in `expo-sqlite` with SQLCipher.
- Generate a random 32-byte key on first use and keep it in `expo-secure-store` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`).
- Fail fast if `PRAGMA cipher_version` is empty.
- A wipe deletes the DB file and the key.

**Rejected:**
- MMKV: key-value only, no indexed lookup.
- Hand-encrypted JSON files: custom crypto and search.

**Consequences:** We need a development build (no Expo Go) and a config-plugin prebuild.
