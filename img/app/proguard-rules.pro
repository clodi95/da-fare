-keepattributes SourceFile,LineNumberTable
# ML Kit crea i suoi componenti per nome, con il costruttore vuoto.
-keep class * implements com.google.firebase.components.ComponentRegistrar { void <init>(); }
