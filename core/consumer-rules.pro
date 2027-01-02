# Keep shared native player and bridge classes intact across apps
-keep class co.rtvcplay.core.PlayerActivity { *; }
-keep class co.rtvcplay.core.WatchPartyController { *; }
-keep class co.rtvcplay.core.WatchPartyController$* { *; }
-keep class co.rtvcplay.core.TvWatchPartyPane { *; }
-keep class co.rtvcplay.core.OfflineDownloadManager { *; }
-keep class androidx.media3.exoplayer.hls.offline.HlsDownloader { *; }
-keep class androidx.media3.exoplayer.offline.ProgressiveDownloader { *; }
-keepattributes Signature,InnerClasses,EnclosingMethod
-keepclassmembers class androidx.media3.** {
    public <init>(...);
}
-dontwarn androidx.media3.**
