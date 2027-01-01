# PDFBox sceglie alcune classi per nome.
-keep class com.tom_roush.pdfbox.pdmodel.encryption.** { *; }
-dontwarn com.gemalto.jp2.**
-dontwarn org.bouncycastle.**
-keepattributes SourceFile,LineNumberTable
# ML Kit crea i suoi componenti per nome, con il costruttore vuoto.
-keep class * implements com.google.firebase.components.ComponentRegistrar { void <init>(); }
