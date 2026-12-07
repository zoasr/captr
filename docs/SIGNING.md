# Code signing (SignPath Foundation, free for OSS)

Captr is signed for free via [SignPath Foundation](https://signpath.org):
OV-level Authenticode certificate issued to SignPath Foundation, private key
on their HSM, artifacts built by this repo's GitHub Actions workflow and
manually approved per release. See the "Code signing policy" section in
`README.md`.

## One-time setup (maintainer)

1. **Apply** at https://signpath.org/apply with:
   - Repository: this GitHub repo (public)
   - License: Apache-2.0 (`LICENSE` at repo root)
   - Download page: GitHub Releases of this repo
   - Description: offline-first desktop translator (screen capture → OCR →
     offline translation overlay)
2. **Enable MFA** on the GitHub account and SignPath account (Foundation requires it).
3. In the [SignPath portal](https://signpath.io), create:
   - Organization (note its ID)
   - Project `captr` with an artifact configuration that signs `*.exe`
     (the NSIS setup EXE; keep the portable zip unsigned or sign its inner EXE
     via a separate policy if desired)
   - Signing policy `captr-release` with metadata restrictions:
     product name = `Captr`, product version must match the built version.
   - API token for the GitHub Actions connector.
4. Set repo configuration (Settings → Secrets and variables → Actions):
   - Secret `SIGNPATH_API_TOKEN`
   - Variables `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`,
     `SIGNPATH_SIGNING_POLICY_SLUG`
5. Roles are documented in `README.md` (Author/Reviewer/Approver).

## Release flow

Tagged releases (`v*`) run `release.yml`:

1. `build-release.ps1` builds unsigned artifacts (+ updater `.sig`/`latest.json`).
2. `signpath/github-action-submit-signing-request` submits the artifact;
   the workflow waits (up to 30 min) — **approve the signing request in the
   SignPath portal** when prompted.
3. Signed artifacts replace the unsigned ones; the workflow re-signs the
   setup EXE with the Tauri updater key (SignPath changes the bytes, so the
   build-time `.sig` is regenerated) and patches `latest.json`.
4. The GitHub release publishes the signed artifacts.

Until the SignPath secrets/variables exist, the workflow builds and publishes
**unsigned** (steps are skipped via the `HAS_SIGNPATH` env bridge) — same
behavior as before, no action needed.

## Alternatives not taken

- **Intel MKL** was dropped from the ct2rs backend (`dnnl` only) because MKL is
  proprietary; SignPath Foundation requires all components to be open source.
- **Certum Open Source** (€49/yr, own-name publisher) and **Azure Artifact
  Signing** ($9.99/mo, US/CA individuals) are paid fallbacks if SignPath
  eligibility ever lapses.
- A purchased OV/EV certificate would use the existing
  `-SigningThumbprint` path in `build-release.ps1` instead (set
  `WINDOWS_PFX_BASE64`/`WINDOWS_PFX_PASSWORD` secrets).
