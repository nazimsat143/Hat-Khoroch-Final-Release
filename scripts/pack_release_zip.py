import os
import shutil
import zipfile

KEEP_AISTUDIO_FILES = {'developer_hero_card.png', 'image_14d00e95.png'}

CHANGED_FILES_CURATED = [
    'HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql',
    'HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP-README.md',
    'HAT-KHOROCH-RLS-SECURITY-HARDENING-AND-VERIFY.sql',
    'supabase/migrations/20261207_allow_inactive_watch_sessions.sql',
    'supabase/migrations/20261206_global_refresh_diagnostics_errors.sql',
    'supabase/migrations/20261205_admin_live_financial_overview.sql',
    'supabase/schema.sql',
    'Hat-Khoroch-Final-Supabase-Migration.sql',
    'src/lib/supabase.ts',
    'src/lib/zipBuilder.ts',
    'src/lib/errorMonitor.ts',
    'src/lib/globalRefresh.ts',
    'src/lib/projectDiagnostics.ts',
    'src/lib/nativeWatchOverlay.ts',
    'src/lib/nativeBridge.ts',
    'src/lib/depositUtils.ts',
    'src/lib/referralAttribution.ts',
    'src/components/common/OfflineBanner.tsx',
    'src/components/common/PWAUpdateManager.tsx',
    'src/components/media/WatchVideoPlayer.tsx',
    'src/components/admin/AdminDiagnosticRefreshCenter.tsx',
    'src/pages/AdminApp.tsx',
    'src/pages/Dashboard.tsx',
    'src/pages/Wallet.tsx',
    'src/pages/MediaHub.tsx',
    'src/pages/InviteWelcome.tsx',
    'src/pages/Register.tsx',
    'src/context/AppSettingsContext.tsx',
    'src/App.tsx',
    'src/main.tsx',
    'android-overlay-source/WatchOverlayService.java',
    'android-overlay-source/WatchOverlayBridge.java',
    'android-overlay-source/MainActivity-snippet.java',
    'scripts/setup-android-overlay.mjs',
    'scripts/setup-admin-android.mjs',
    '.github/workflows/build-user-apk.yml',
    '.github/workflows/build-admin-apk.yml',
    '.env.example',
    'public/download.html',
    'public/_headers',
    'scripts/pack_release_zip.py',
    'BUILD-REPORT-BN.md',
    'TESTING-AND-LIMITATIONS-REPORT.md',
    'PROJECT-SETUP-DEPLOYMENT-GUIDE.md',
    'FUTURE-UPDATE-GUIDE.md',
    'CHATGPT-PROJECT-HANDOVER.md',
    'CHANGELOG.md',
    'DATABASE-SCHEMA-BACKUP-README.md',
    'DIAGNOSTIC-AND-REFRESH-GUIDE-BN.md',
]

DOCS_FILES_CURATED = [
    'README.md',
    'HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP-README.md',
    'FUTURE-UPDATE-GUIDE.md',
    'CHATGPT-PROJECT-HANDOVER.md',
    'CHANGELOG.md',
    'DATABASE-SCHEMA-BACKUP-README.md',
    'DIAGNOSTIC-AND-REFRESH-GUIDE-BN.md',
    'ADMIN-APP-BLUEPRINT-IMPLEMENTATION-BN.md',
    'ANDROID-APK-TWA-SETUP-BN.md',
    'ANDROID-RELEASE-CHECKLIST-BN.md',
    'ANDROID-UPDATE-AND-VERSIONING-BN.md',
    'NETLIFY-SUPABASE-APK-RELEASE-GUIDE-BN.md',
    'DEPLOY-READ-ME-BN.md',
    'FINAL-HANDOVER-BN.md',
    'SECURITY-HARDENING-REPORT-BN.md',
    'BUILD-REPORT-BN.md',
    'TESTING-AND-LIMITATIONS-REPORT.md',
    'PROJECT-SETUP-DEPLOYMENT-GUIDE.md',
]

DIAGNOSTIC_DOCS_CURATED = [
    'DIAGNOSTIC-AND-REFRESH-GUIDE-BN.md',
    'HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP-README.md',
    'HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql',
    'FUTURE-UPDATE-GUIDE.md',
    'CHATGPT-PROJECT-HANDOVER.md',
    'CHANGELOG.md',
    'DATABASE-SCHEMA-BACKUP-README.md',
    'supabase/migrations/20261206_global_refresh_diagnostics_errors.sql',
]

ANDROID_BUILD_CONFIG_CURATED = [
    'package.json',
    'capacitor.config.ts',
    'vite.config.ts',
    'tsconfig.json',
    'tsconfig.app.json',
    'tailwind.config.js',
    '.gitignore',
    '.env.example',
    '.github/workflows/build-user-apk.yml',
    '.github/workflows/build-admin-apk.yml',
    'scripts/setup-android-overlay.mjs',
    'scripts/setup-admin-android.mjs',
    'scripts/bump-apk-version.mjs',
    'scripts/build-release-apks.sh',
    'scripts/verify-android-build-ready.mjs',
    'scripts/test-android-apk-bridge.mjs',
    'android-overlay-source/MainActivity-snippet.java',
    'android-overlay-source/WatchOverlayBridge.java',
    'android-overlay-source/WatchOverlayService.java',
    'android-overlay-source/AndroidManifest-overlay-snippet.xml',
    'admin-android-source/capacitor.config.json',
    'admin-android-source/package.json',
    'admin-android-source/www/index.html',
    'admin-android-source/www/app.js',
    'admin-android-source/www/config.js',
    'admin-android-source/www/manifest.webmanifest',
    'admin-android-source/www/sw.js',
    'public/.well-known/assetlinks.json',
    'src/lib/pwa.ts',
    'ANDROID-APK-RELEASE-BUILD-GUIDE.md',
]

ANDROID_RELEASE_DOCS_CURATED = [
    'ANDROID-APK-RELEASE-BUILD-GUIDE.md',
    'ANDROID-APK-TWA-SETUP-BN.md',
    'ANDROID-RELEASE-CHECKLIST-BN.md',
    'ANDROID-UPDATE-AND-VERSIONING-BN.md',
    'NATIVE-ANDROID-FREE-BUILD-BN.md',
    'NATIVE-ANDROID-WATCH-OVERLAY-BN.md',
    'ADMIN-APP-BLUEPRINT-IMPLEMENTATION-BN.md',
    'NETLIFY-SUPABASE-APK-RELEASE-GUIDE-BN.md',
    'BUILD-REPORT-BN.md',
    'TESTING-AND-LIMITATIONS-REPORT.md',
    'PROJECT-SETUP-DEPLOYMENT-GUIDE.md',
    'FUTURE-UPDATE-GUIDE.md',
]

EXCLUDE_DIRS = {
    'node_modules', '.git', '.aistudio', 'dist', '.cache', '__pycache__', 'dev-dist'
}

SECRET_FILES = {'.env', '.env.local', '.env.production'}
PUBLIC_MIRROR_FILES = (
    'HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql',
    'HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP-README.md',
    'HAT-KHOROCH-RLS-SECURITY-HARDENING-AND-VERIFY.sql',
    'BUILD-REPORT-BN.md',
    'TESTING-AND-LIMITATIONS-REPORT.md',
    'PROJECT-SETUP-DEPLOYMENT-GUIDE.md',
)


def should_skip_file(rel_path: str, filename: str) -> bool:
    if filename in SECRET_FILES or filename.endswith('.zip') or filename.endswith('.pyc') or filename.endswith('.keystore') or filename.endswith('.jks'):
        return True
    norm = rel_path.replace('\\', '/')
    if norm.startswith('public/') and filename in PUBLIC_MIRROR_FILES:
        return True
    if 'assets/aistudio/' in norm and filename not in KEEP_AISTUDIO_FILES:
        return True
    return False


def write_zip_from_walk(root_dir: str, output_zip_path: str, extra_exclude_dirs: set[str] | None = None, label: str = 'archive') -> None:
    os.makedirs(os.path.dirname(output_zip_path), exist_ok=True)
    excludes = set(EXCLUDE_DIRS)
    if extra_exclude_dirs:
        excludes.update(extra_exclude_dirs)
    count = 0
    with zipfile.ZipFile(output_zip_path, 'w', zipfile.ZIP_DEFLATED) as zipf:
        for root, dirs, files in os.walk(root_dir):
            dirs[:] = sorted([d for d in dirs if d not in excludes])
            for file in sorted(files):
                full_path = os.path.join(root, file)
                rel_path = os.path.relpath(full_path, root_dir).replace('\\', '/')
                if should_skip_file(rel_path, file):
                    continue
                zipf.write(full_path, arcname=rel_path)
                count += 1
    verify_zip_integrity(output_zip_path)
    size_mb = os.path.getsize(output_zip_path) / (1024 * 1024)
    print(f"Created {label}: {output_zip_path} ({count} files, {size_mb:.2f} MB)")


def write_zip_from_list(base_dir: str, rel_paths: list[str], output_zip_path: str, label: str) -> None:
    os.makedirs(os.path.dirname(output_zip_path), exist_ok=True)
    count = 0
    with zipfile.ZipFile(output_zip_path, 'w', zipfile.ZIP_DEFLATED) as zipf:
        for rel in rel_paths:
            full_path = os.path.join(base_dir, rel)
            if os.path.isfile(full_path):
                zipf.write(full_path, arcname=rel.replace('\\', '/'))
                count += 1
    verify_zip_integrity(output_zip_path)
    size_kb = os.path.getsize(output_zip_path) / 1024
    print(f"Created {label}: {output_zip_path} ({count} files, {size_kb:.1f} KB)")


def write_database_backup_zip(base_dir: str, output_zip_path: str) -> None:
    os.makedirs(os.path.dirname(output_zip_path), exist_ok=True)
    candidates: list[str] = []
    for root, dirs, files in os.walk(os.path.join(base_dir, 'supabase')):
        dirs[:] = sorted(dirs)
        for f in sorted(files):
            if f.endswith('.sql') or f.endswith('.md'):
                candidates.append(os.path.relpath(os.path.join(root, f), base_dir).replace('\\', '/'))
    for f in sorted(os.listdir(base_dir)):
        if (f.endswith('.sql') or f in ('DATABASE-SCHEMA-BACKUP-README.md', 'HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP-README.md')) and os.path.isfile(os.path.join(base_dir, f)):
            candidates.append(f)

    deduped = sorted(set(candidates))
    write_zip_from_list(base_dir, deduped, output_zip_path, 'Database Schema Backup ZIP')


def make_dist_zip(dist_dir: str, output_zip_path: str) -> None:
    if not os.path.exists(dist_dir):
        print(f"Skipping dist zip (missing {dist_dir})")
        return
    os.makedirs(os.path.dirname(output_zip_path), exist_ok=True)
    count = 0
    with zipfile.ZipFile(output_zip_path, 'w', zipfile.ZIP_DEFLATED) as zipf:
        for root, dirs, files in os.walk(dist_dir):
            dirs[:] = sorted(dirs)
            for file in sorted(files):
                full_path = os.path.join(root, file)
                rel_path = os.path.relpath(full_path, dist_dir).replace('\\', '/')
                if should_skip_file(rel_path, file):
                    continue
                zipf.write(full_path, arcname=rel_path)
                count += 1
    verify_zip_integrity(output_zip_path)
    size_mb = os.path.getsize(output_zip_path) / (1024 * 1024)
    print(f"Created Netlify dist archive: {output_zip_path} ({count} files, {size_mb:.2f} MB)")


def verify_zip_integrity(zip_path: str) -> None:
    with zipfile.ZipFile(zip_path, 'r') as zf:
        bad = zf.testzip()
        if bad is not None:
            raise RuntimeError(f"Corrupt ZIP entry detected in {zip_path}: {bad}")
        if len(zf.namelist()) == 0:
            raise RuntimeError(f"Empty ZIP archive generated: {zip_path}")


if __name__ == '__main__':
    src = '/app/applet'
    public_dir = os.path.join(src, 'public')
    dist_dir = os.path.join(src, 'dist')

    # Mirror SQL Setup & README into public/ (and dist/ below) before packing dist ZIP
    for fname in PUBLIC_MIRROR_FILES:
        src_file = os.path.join(src, fname)
        if os.path.isfile(src_file):
            shutil.copy2(src_file, os.path.join(public_dir, fname))
            if os.path.exists(dist_dir):
                shutil.copy2(src_file, os.path.join(dist_dir, fname))

    # 1. Complete Source ZIP (+ legacy compatibility aliases)
    source_primary = os.path.join(public_dir, 'Hat-Khoroch-Final-Complete-Source.zip')
    source_compat = os.path.join(public_dir, 'Hat-Khoroch-Final-Production-Complete.zip')
    source_asset = os.path.join(public_dir, 'assets', 'aistudio', 'Hat-Khoroch-Updated-Netlify-Source-20261031.zip')
    write_zip_from_walk(src, source_primary, label='Complete Source ZIP')
    shutil.copy2(source_primary, source_compat)
    os.makedirs(os.path.dirname(source_asset), exist_ok=True)
    shutil.copy2(source_primary, source_asset)

    # 2. GitHub Upload Package ZIP (clean repository ready to commit/push, excludes android build intermediates)
    github_zip = os.path.join(public_dir, 'Hat-Khoroch-Final-GitHub-Upload-Package.zip')
    write_zip_from_walk(
        src,
        github_zip,
        extra_exclude_dirs={'build', '.gradle', 'captures', '.idea'},
        label='GitHub Upload Package ZIP',
    )

    # 3. Changed Files Package ZIP
    changed_zip = os.path.join(public_dir, 'Hat-Khoroch-Final-Changed-Files-Package.zip')
    write_zip_from_list(src, CHANGED_FILES_CURATED, changed_zip, 'Changed Files Package ZIP')

    # 4. Netlify Build ZIP (+ legacy Netlify-Production compatibility alias)
    netlify_build_zip = os.path.join(public_dir, 'Hat-Khoroch-Final-Netlify-Build.zip')
    netlify_compat_zip = os.path.join(public_dir, 'Hat-Khoroch-Final-Netlify-Production.zip')
    make_dist_zip(dist_dir, netlify_build_zip)
    if os.path.exists(netlify_build_zip):
        shutil.copy2(netlify_build_zip, netlify_compat_zip)

    # 5. Database Backup ZIP (Schema, migrations & README only — zero PII/user data)
    db_zip = os.path.join(public_dir, 'Hat-Khoroch-Final-Database-Backup.zip')
    write_database_backup_zip(src, db_zip)

    # 6. Project Documentation ZIP
    docs_zip = os.path.join(public_dir, 'Hat-Khoroch-Final-Documentation.zip')
    write_zip_from_list(src, DOCS_FILES_CURATED, docs_zip, 'Project Documentation ZIP')

    # 7. Diagnostic System Documentation ZIP
    diag_docs_zip = os.path.join(public_dir, 'Hat-Khoroch-Final-Diagnostic-System-Documentation.zip')
    write_zip_from_list(src, DIAGNOSTIC_DOCS_CURATED, diag_docs_zip, 'Diagnostic System Documentation ZIP')

    # 8. Dedicated Android APK Build-Ready Deliverables
    android_source_zip = os.path.join(public_dir, 'Hat-Khoroch-Android-Build-Ready-Source.zip')
    write_zip_from_walk(
        src,
        android_source_zip,
        extra_exclude_dirs={'build', '.gradle', 'captures', '.idea', 'release-apks'},
        label='Android Build-Ready Source ZIP',
    )

    android_cfg_zip = os.path.join(public_dir, 'Hat-Khoroch-Android-Build-Configuration.zip')
    write_zip_from_list(src, ANDROID_BUILD_CONFIG_CURATED, android_cfg_zip, 'Android Build Configuration ZIP')

    android_docs_zip = os.path.join(public_dir, 'Hat-Khoroch-Android-Release-Documentation.zip')
    write_zip_from_list(src, ANDROID_RELEASE_DOCS_CURATED, android_docs_zip, 'Android Release Documentation ZIP')

    # Mirror all public release ZIPs into dist/ for built static hosting / preview serving
    all_release_zips = [
        'Hat-Khoroch-Final-Complete-Source.zip',
        'Hat-Khoroch-Final-Production-Complete.zip',
        'Hat-Khoroch-Final-GitHub-Upload-Package.zip',
        'Hat-Khoroch-Final-Changed-Files-Package.zip',
        'Hat-Khoroch-Final-Netlify-Build.zip',
        'Hat-Khoroch-Final-Netlify-Production.zip',
        'HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql',
        'HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP-README.md',
        'HAT-KHOROCH-RLS-SECURITY-HARDENING-AND-VERIFY.sql',
        'BUILD-REPORT-BN.md',
        'TESTING-AND-LIMITATIONS-REPORT.md',
        'PROJECT-SETUP-DEPLOYMENT-GUIDE.md',
        'Hat-Khoroch-Final-Database-Backup.zip',
        'Hat-Khoroch-Final-Documentation.zip',
        'Hat-Khoroch-Final-Diagnostic-System-Documentation.zip',
        'Hat-Khoroch-Android-Build-Ready-Source.zip',
        'Hat-Khoroch-Android-Build-Configuration.zip',
        'Hat-Khoroch-Android-Release-Documentation.zip',
    ]
    if os.path.exists(dist_dir):
        for fname in all_release_zips:
            src_zip = os.path.join(public_dir, fname)
            if os.path.exists(src_zip):
                shutil.copy2(src_zip, os.path.join(dist_dir, fname))
                print(f"Copied {fname} -> dist/{fname}")
        dist_asset_zip = os.path.join(dist_dir, 'assets', 'aistudio', 'Hat-Khoroch-Updated-Netlify-Source-20261031.zip')
        if os.path.exists(source_asset):
            os.makedirs(os.path.dirname(dist_asset_zip), exist_ok=True)
            shutil.copy2(source_asset, dist_asset_zip)
            print("Copied assets/aistudio/Hat-Khoroch-Updated-Netlify-Source-20261031.zip -> dist/assets/aistudio/")
