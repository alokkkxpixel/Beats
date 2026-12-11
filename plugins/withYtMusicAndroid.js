/**
 * Expo config plugin for the `yt-music` native module.
 *
 * Two Android build facts have to be true for it to work:
 *
 *  1. JitPack is on the repository list — InnerTubeX is published there under
 *     `com.github.MetrolistGroup`.
 *  2. Cleartext HTTP is allowed to loopback only. The audio proxy is
 *     `http://127.0.0.1:<port>/audio/<id>`, and Android blocks cleartext by
 *     default from API 28. A network security config keeps that exception
 *     scoped to localhost instead of enabling cleartext app-wide.
 */
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withGradleProperties,
  withProjectBuildGradle,
  withSettingsGradle,
} = require("@expo/config-plugins");
const fs = require("fs");
const path = require("path");

const JITPACK = "https://jitpack.io";

/**
 * KSP has no release numbered after Kotlin 2.3.1, so Expo's own lookup table
 * (`KSPLookup`) throws "Can't find KSP version for Kotlin version '2.4.10'"
 * the moment `kotlinVersion` is 2.4.x.
 *
 * KSP2 versions are standalone `2.x.y` numbers deliberately decoupled from the
 * Kotlin version (KSP2 only requires KGP >= 2.2.10), so pinning the latest KSP2
 * works with Kotlin 2.4.10. Expo's plugin uses `setIfNotExist`, and
 * expo-image / expo-updates / expo-modules-core all read the same root
 * property, so setting `ext.kspVersion` here satisfies every consumer.
 */
const KSP_VERSION = "2.3.15";

/**
 * InnerTubeX v0.7.0 is published with `minCompileSdk=37` in its AAR metadata,
 * so `:app` must compile against API 37.
 *
 * API 37 only ships as a "minor" SDK (`platforms;android-37.0`) — Google no
 * longer publishes a plain `android-37` platform, and AGP 8.12 (the version RN
 * 0.83 pins) has no `compileSdkMinor`, so it looks for `android-37`, finds
 * nothing, and fails with "Failed to find target with hash string 'android-37'".
 *
 * AGP 8.13 added `compileSdkMinor`, so the working combination is:
 *   AGP 8.13.2 + compileSdk = 37 + compileSdkMinor = 0  →  platforms;android-37.0
 * 8.13 is the last 8.x release and is API-compatible with the Expo/RN templates;
 * AGP 9 would be a much larger change.
 */
const AGP_VERSION = "8.13.2";
const COMPILE_SDK = 37;
const COMPILE_SDK_MINOR = 0;
const COMPILE_SDK_SUPPRESS = "37,37.0";

/**
 * Ktor's OkHttp engine (InnerTubeX) resolves OkHttp to 5.x, while React Native
 * 0.83 / Expo 55 still pin `okhttp-urlconnection` 4.9.2. The 4.9.2 cookie jar
 * references `okhttp3.internal.Util`, which OkHttp 5 removed, so any React
 * Native fetch that reads a cookie crashes the process with
 * `NoClassDefFoundError: okhttp3.internal.Util`.
 *
 * Forcing the whole OkHttp family to one version keeps the cookie jar and the
 * networking stack binary-compatible. This has to be applied to every project
 * configuration, not just `:app`, because library modules resolve their own
 * runtime classpaths during packaging.
 */
const OKHTTP_VERSION = "5.3.2";
const OKIO_VERSION = "3.17.0";

const withOkHttpAlignment = (config) =>
  withProjectBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== "groovy") return cfg;
    let content = cfg.modResults.contents;
    if (content.includes(`okhttp-urlconnection:${OKHTTP_VERSION}`)) return cfg;

    const anchor = /allprojects\s*\{/;
    if (!anchor.test(content)) return cfg;

    const forceBlock = `
  // Keep OkHttp and its companion artifacts on the version Ktor/InnerTubeX
  // target. Mixing 4.x urlconnection with a 5.x core breaks cookies at runtime.
  configurations.all {
    resolutionStrategy {
      force 'com.squareup.okhttp3:okhttp:${OKHTTP_VERSION}'
      force 'com.squareup.okhttp3:okhttp-urlconnection:${OKHTTP_VERSION}'
      force 'com.squareup.okhttp3:okhttp-brotli:${OKHTTP_VERSION}'
      force 'com.squareup.okio:okio:${OKIO_VERSION}'
    }
  }
`;

    cfg.modResults.contents = content.replace(anchor, `allprojects {${forceBlock}`);
    return cfg;
  });

const withAgpVersion = (config) =>
  withProjectBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== "groovy") return cfg;
    let content = cfg.modResults.contents;
    const pattern =
      /classpath\(\s*['"]com\.android\.tools\.build:gradle(?::[^'"]*)?['"]\s*\)/;
    if (!pattern.test(content)) return cfg;
    content = content.replace(
      pattern,
      `classpath('com.android.tools.build:gradle:${AGP_VERSION}')`,
    );
    cfg.modResults.contents = content;
    return cfg;
  });

const withCompileSdkMinor = (config) =>
  withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== "groovy") return cfg;
    let content = cfg.modResults.contents;
    if (/compileSdkMinor\s+\d+/.test(content)) return cfg;
    if (!/compileSdk\s+rootProject\.ext\.compileSdkVersion/.test(content)) {
      return cfg;
    }
    cfg.modResults.contents = content.replace(
      /(compileSdk\s+rootProject\.ext\.compileSdkVersion)/,
      `$1\n    compileSdkMinor ${COMPILE_SDK_MINOR}`,
    );
    return cfg;
  });

const withCompileSdk = (config) =>
  withGradleProperties(config, (cfg) => {
    const key = "android.suppressUnsupportedCompileSdk";
    const existing = cfg.modResults.find(
      (item) => item.type === "property" && item.key === key,
    );
    if (existing) {
      existing.value = COMPILE_SDK_SUPPRESS;
    } else {
      cfg.modResults.push({
        type: "property",
        key,
        value: COMPILE_SDK_SUPPRESS,
      });
    }
    return cfg;
  });

const withKspVersion = (config) =>
  withProjectBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== "groovy") return cfg;
    let content = cfg.modResults.contents;
    if (content.includes("ext.kspVersion")) return cfg;

    const anchor = /apply plugin:\s*["']expo-root-project["']/;
    if (!anchor.test(content)) return cfg;

    cfg.modResults.contents = content.replace(
      anchor,
      `ext.kspVersion = "${KSP_VERSION}"\n\n$&`,
    );
    return cfg;
  });

function addJitPackToRepositories(contents) {
  if (contents.includes("jitpack.io")) return contents;

  // Groovy: allprojects { repositories { ... } }
  if (/allprojects\s*\{[\s\S]*?repositories\s*\{/.test(contents)) {
    return contents.replace(
      /(allprojects\s*\{[\s\S]*?repositories\s*\{)/,
      `$1\n        maven { url '${JITPACK}' }`,
    );
  }

  return contents;
}

const withJitPack = (config) =>
  withProjectBuildGradle(config, (cfg) => {
    if (cfg.modResults.language === "groovy") {
      cfg.modResults.contents = addJitPackToRepositories(cfg.modResults.contents);
    }
    return cfg;
  });

const withJitPackSettings = (config) =>
  withSettingsGradle(config, (cfg) => {
    if (cfg.modResults.language !== "groovy") return cfg;
    let contents = cfg.modResults.contents;
    if (contents.includes("jitpack.io")) return cfg;

    // Newer templates centralise repositories here and fail project-level ones.
    if (/dependencyResolutionManagement\s*\{[\s\S]*?repositories\s*\{/.test(contents)) {
      contents = contents.replace(
        /(dependencyResolutionManagement\s*\{[\s\S]*?repositories\s*\{)/,
        `$1\n        maven { url '${JITPACK}' }`,
      );
    } else {
      contents += `\ndependencyResolutionManagement {\n  repositories {\n    maven { url '${JITPACK}' }\n  }\n}\n`;
    }
    cfg.modResults.contents = contents;
    return cfg;
  });

const withCleartextManifest = (config) =>
  withAndroidManifest(config, (cfg) => {
    const application = cfg.modResults.manifest.application?.[0];
    if (application) {
      application.$ = application.$ ?? {};
      application.$["android:networkSecurityConfig"] = "@xml/network_security_config";
    }
    return cfg;
  });

const NETWORK_SECURITY_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <!-- Everything else keeps Android's default: no cleartext. -->
  <base-config cleartextTrafficPermitted="false" />
  <!-- The yt-music loopback audio proxy. -->
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">127.0.0.1</domain>
    <domain includeSubdomains="false">localhost</domain>
  </domain-config>
</network-security-config>
`;

const withNetworkSecurityConfig = (config) =>
  withDangerousMod(config, [
    "android",
    async (cfg) => {
      const resXml = path.join(
        cfg.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "res",
        "xml",
      );
      fs.mkdirSync(resXml, { recursive: true });
      fs.writeFileSync(
        path.join(resXml, "network_security_config.xml"),
        NETWORK_SECURITY_CONFIG,
      );
      return cfg;
    },
  ]);

module.exports = function withYtMusicAndroid(config) {
  return withNetworkSecurityConfig(
    withCleartextManifest(
      withJitPackSettings(
        withJitPack(
          withCompileSdkMinor(
            withAgpVersion(
              withCompileSdk(withOkHttpAlignment(withKspVersion(config))),
            ),
          ),
        ),
      ),
    ),
  );
};
