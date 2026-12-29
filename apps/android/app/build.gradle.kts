plugins {
    alias(libs.plugins.android.application)
}

val signing = SigningValues.from(System.getenv(), rootDir.parentFile.parentFile)

android {
    namespace = "net.digitalbc.relicrat"
    compileSdk {
        version = release(37)
    }
    buildToolsVersion = "36.1.0"

    defaultConfig {
        applicationId = "net.digitalbc.relicrat"
        // Android 10 is the oldest version that still receives current WebView releases.
        minSdk = 29
        // Targeting 37 would need the ACCESS_LOCAL_NETWORK permission for home-network addresses.
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    if (signing != null) {
        signingConfigs.create("release") {
            storeFile = signing.storeFile
            storePassword = signing.storePassword
            keyAlias = signing.keyAlias
            keyPassword = signing.keyPassword
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release")
        }
    }
    // Local HTTPS tests only: extra debug resources that trust a throwaway certificate. See README.md.
    System.getenv("RELICRAT_DEBUG_RES")?.let { sourceSets.getByName("debug").res.directories.add(it) }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    // Store dependency details are encrypted for Google Play and unreadable to owners.
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }
    lint {
        warningsAsErrors = true
        // See targetSdk above. Versions are pinned on purpose and updated by hand. Shortcut use is not tracked.
        disable += listOf("OldTargetApi", "ReportShortcutUsage", "GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion")
    }
}

dependencies {
    implementation(libs.androidx.core)
    implementation(libs.androidx.activity)
    implementation(libs.androidx.webkit)
    testImplementation(libs.junit)
    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.androidx.test.core)
    androidTestImplementation(libs.androidx.test.junit)
    androidTestImplementation(libs.androidx.test.uiautomator)
}
