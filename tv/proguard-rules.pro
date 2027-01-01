# Keep native Android TV activities
-keep class co.rtvcplay.tv.MainActivity { *; }
-keep class co.rtvcplay.core.PlayerActivity { *; }

# Keep WebView JavaScript bridge intact after R8 shrinking
-keepclassmembers class co.rtvcplay.tv.MainActivity$AndroidTVBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface
-keepattributes *Annotation*
-keep class co.rtvcplay.tv.MainActivity$AndroidTVBridge { *; }
