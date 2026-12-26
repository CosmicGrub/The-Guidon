# Android release-signing continuity

GUIDON Android updates must remain signed by the established release identity. This document records the **public certificate identity only**; private key material and keystore passwords must never be committed.

## Canonical signer

The canonical signer was independently recovered from the owner-supplied pre-work `GUIDON-1.4.7-release.apk` and cross-checked against the newest pre-work Android release pair, `v1.9.0`.

- Subject: `CN=GUIDON, OU=Leader Development, O=GUIDON, C=US`
- Key: RSA 4096-bit
- SHA-256 certificate fingerprint: `83:A0:CA:E6:88:A7:14:AA:00:80:22:D9:AB:8B:E5:84:0D:32:7C:7B:0F:6E:67:3E:42:6F:E1:13:ED:1E:1D:A2`
- Normalized fingerprint used by CI: `83a0cae688a714aa008022d9ab8be5840d327c7b0f6e673e426fe113ed1e1da2`

The following pre-work artifacts were verified to carry that exact same signer certificate:

1. `GUIDON-1.4.7-release.apk` (removed from the tree in December 2026; `git show 35260c2:releases/v1.4.7/GUIDON-1.4.7-release.apk > GUIDON-1.4.7-release.apk` recovers it)
2. `GUIDON-1.9.0-android.apk`
3. `GUIDON-1.9.0-android.aab`

The `v1.10.0` GitHub Release contains no Android APK/AAB, so `v1.9.0` is the newest pre-work Android pair available for continuity verification.

## The current pin

`android/signing-cert.sha256` holds the fingerprint of the one certificate releases are signed with. It is the only place to change if the key is ever replaced. The signer above is the one every release up to v1.18.1 carries.

## If the key is lost

The owner runs `tools/android-signing-key.cmd` on their own PC. It first checks the key in the old working copy. If that is the original, it makes nothing. Otherwise it makes a new key in `GUIDON-signing-key` in the owner's profile folder, never replacing a file, and writes the public fingerprint to `RESULT.txt` beside the script.

Android refuses to install an update signed by a different key, and rotating to a new key needs the old one. So a replacement costs every Android user one uninstall, which erases what the app saved (`allowBackup` is off). A change of signer therefore needs, in the same release:

1. the new fingerprint in `android/signing-cert.sha256`;
2. release notes that tell Android users to use Profile, **Export backup**, before uninstalling, and which data a normal backup leaves out;
3. a line in this document saying which version changed signer, and why.

The v1.9.0 audit below keeps checking the original signer: old releases do not change.

## Enforcement

`.github/workflows/android-signing-audit.yml` downloads the `v1.9.0` APK and AAB and verifies both against the canonical fingerprint above.

`.github/workflows/release-assets.yml` reconstructs the existing release keystore from GitHub Actions secrets, builds the release APK and AAB, verifies both package signatures, extracts both signer certificates, and refuses publication unless:

- the APK signer equals the fingerprint in `android/signing-cert.sha256`;
- the AAB signer equals the same fingerprint; and
- the APK and AAB signer fingerprints equal each other.

The GUIDON release certificate is intentionally self-signed. The AAB verifier therefore checks JAR signature integrity and then pins the exact signer certificate instead of treating public-CA trust as an Android update-signing requirement.

## Private-key rule

An APK or AAB contains the public signing certificate, **not the private signing key**. These artifacts can prove which key identity must be used, but they cannot recreate the private key. The established `keys/guidon-release.jks` (or the equivalent keystore reconstructed from Actions secrets) must contain the private key for the certificate pinned in `android/signing-cert.sha256`. A mismatched keystore must fail the release rather than create an update-incompatible Android build.
