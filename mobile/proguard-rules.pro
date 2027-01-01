# Keep native Mobile activities
-keep class co.rtvcplay.mobile.MainActivity { *; }
-keep class co.rtvcplay.core.PlayerActivity { *; }

# Keep WebView JavaScript bridges intact after R8 shrinking
-keepclassmembers class co.rtvcplay.mobile.MainActivity$AndroidTVCompatBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class co.rtvcplay.mobile.MainActivity$AndroidMobileBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface
-keepattributes *Annotation*
-keep class co.rtvcplay.mobile.MainActivity$AndroidTVCompatBridge { *; }
-keep class co.rtvcplay.mobile.MainActivity$AndroidMobileBridge { *; }
