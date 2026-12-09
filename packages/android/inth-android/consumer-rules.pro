# AndroidX Startup loads this class by its manifest name.
-keep,allowoptimization class com.inth.android.InthInitializer {
    public <init>();
}

# Automatic integrations (com.inth.INTEGRATIONS, NativeConfig.automaticIntegrations) call
# these vendor SDK members by name, with no compile-time dependency on the SDKs. Keep
# exactly the members used, so a minified app still has them under these names. Each
# rule matches nothing in an app without that SDK. Keep in step with VendorNames in
# integrations/automatic-integrations.kt.

# Google Analytics for Firebase
-keep class com.google.firebase.analytics.FirebaseAnalytics {
    public static com.google.firebase.analytics.FirebaseAnalytics getInstance(android.content.Context);
    public void setConsent(java.util.Map);
    public void setAnalyticsCollectionEnabled(boolean);
}
-keep enum com.google.firebase.analytics.FirebaseAnalytics$ConsentType {
    public static **[] values();
    public static ** AD_STORAGE;
    public static ** ANALYTICS_STORAGE;
    public static ** AD_USER_DATA;
    public static ** AD_PERSONALIZATION;
}
-keep enum com.google.firebase.analytics.FirebaseAnalytics$ConsentStatus {
    public static **[] values();
    public static ** GRANTED;
    public static ** DENIED;
}

# AppsFlyer SDK 6
-keep class com.appsflyer.AppsFlyerLib {
    public static com.appsflyer.AppsFlyerLib getInstance();
    public void setConsentData(com.appsflyer.AppsFlyerConsent);
    public void stop(boolean, android.content.Context);
    public void start(android.content.Context);
}
-keep class com.appsflyer.AppsFlyerConsent {
    public <init>(java.lang.Boolean, java.lang.Boolean, java.lang.Boolean, java.lang.Boolean);
}
-keepnames class com.appsflyer.share.AppsFlyerConsent

# Adjust SDK v5
-keep class com.adjust.sdk.Adjust {
    public static void enable();
    public static void disable();
    public static void trackThirdPartySharing(com.adjust.sdk.AdjustThirdPartySharing);
}
-keep class com.adjust.sdk.AdjustThirdPartySharing {
    public <init>(java.lang.Boolean);
    public void addGranularOption(java.lang.String, java.lang.String, java.lang.String);
}

# Branch SDK 5
-keep class io.branch.referral.Branch {
    public static io.branch.referral.Branch getInstance();
    public void setConsumerProtectionAttributionLevel(io.branch.referral.Defines$BranchAttributionLevel);
    public void setDMAParamsForEEA(boolean, boolean, boolean);
}
-keep enum io.branch.referral.Defines$BranchAttributionLevel {
    public static **[] values();
    public static ** FULL;
    public static ** MINIMAL;
    public static ** NONE;
}

# Singular
-keep class com.singular.sdk.Singular {
    public static boolean init(android.content.Context, com.singular.sdk.SingularConfig);
    public static void limitDataSharing(boolean);
    public static void stopAllTracking();
    public static void resumeAllTracking();
    public static void trackingOptIn();
}
-keep class com.singular.sdk.SingularConfig {
    public <init>(java.lang.String, java.lang.String);
    public com.singular.sdk.SingularConfig withLimitDataSharing(boolean);
}

# PostHog
-keep class com.posthog.PostHog {
    public static void optIn();
    public static void optOut();
}

# The library names these classes only as strings, so an app without an SDK has nothing
# for these rules to match.
-dontwarn com.google.firebase.analytics.FirebaseAnalytics
-dontwarn com.google.firebase.analytics.FirebaseAnalytics$ConsentType
-dontwarn com.google.firebase.analytics.FirebaseAnalytics$ConsentStatus
-dontwarn com.appsflyer.AppsFlyerLib
-dontwarn com.appsflyer.AppsFlyerConsent
-dontwarn com.appsflyer.share.AppsFlyerConsent
-dontwarn com.adjust.sdk.Adjust
-dontwarn com.adjust.sdk.AdjustThirdPartySharing
-dontwarn io.branch.referral.Branch
-dontwarn io.branch.referral.Defines$BranchAttributionLevel
-dontwarn com.singular.sdk.Singular
-dontwarn com.singular.sdk.SingularConfig
-dontwarn com.posthog.PostHog
