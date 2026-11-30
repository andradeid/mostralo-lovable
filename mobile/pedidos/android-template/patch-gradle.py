"""Assinatura fixa e versão crescente no app/build.gradle gerado pelo Capacitor.

Uso: python3 patch-gradle.py android/app/build.gradle <versionCode> <versionName>
- Assina o debug com android-template/debug.keystore (mesma chave em todo build: instala por cima).
- versionCode = número do build (o Android exige versão crescente para atualizar).
- Versão de loja (AAB): com UPLOAD_KEYSTORE e UPLOAD_PASSWORD no ambiente, o release sai assinado com a
  chave de envio da Google Play (segredos ANDROID_UPLOAD_KEYSTORE/ANDROID_UPLOAD_PASSWORD no GitHub; apelido "upload").
"""
import os
import re
import sys

path, code, name = sys.argv[1], sys.argv[2], sys.argv[3]
g = open(path, encoding='utf-8').read()

g = re.sub(r'versionCode\s+\d+', f'versionCode {int(code)}', g)
g = re.sub(r'versionName\s+"[^"]*"', f'versionName "{name}"', g)

signing = '''
    signingConfigs {
        fixo {
            storeFile file("../../android-template/debug.keystore")
            storePassword "android"
            keyAlias "androiddebugkey"
            keyPassword "android"
        }
    }
'''
if 'signingConfigs' not in g:
    g = g.replace('    buildTypes {', signing + '    buildTypes {', 1)

# Debug com a chave fixa de teste; release com a chave de envio da Play (abaixo)
if 'signingConfig signingConfigs.fixo' not in g:
    g = re.sub(r'(buildTypes\s*\{)', r'\1\n        debug {\n            signingConfig signingConfigs.fixo\n        }', g, count=1)

if os.environ.get('UPLOAD_KEYSTORE') and 'signingConfigs.upload' not in g:
    upload = '''
        upload {
            storeFile file(System.getenv("UPLOAD_KEYSTORE"))
            storePassword System.getenv("UPLOAD_PASSWORD")
            keyAlias "upload"
            keyPassword System.getenv("UPLOAD_PASSWORD")
        }
'''
    g = re.sub(r'(signingConfigs\s*\{)', lambda m: m.group(1) + upload, g, count=1)
    g = re.sub(r'(buildTypes\s*\{[\s\S]*?release\s*\{)', lambda m: m.group(1) + '\n            signingConfig signingConfigs.upload', g, count=1)

open(path, 'w', encoding='utf-8').write(g)

# Android 16 (API 36): exigido pela Google Play desde 31/08/2026. O Capacitor 7 sai com 35 e AGP 8.7.2.
root = os.path.dirname(os.path.dirname(os.path.abspath(path)))
v = os.path.join(root, 'variables.gradle')
if os.path.exists(v):
    t = open(v, encoding='utf-8').read()
    t = re.sub(r'compileSdkVersion\s*=\s*\d+', 'compileSdkVersion = 36', t)
    t = re.sub(r'targetSdkVersion\s*=\s*\d+', 'targetSdkVersion = 36', t)
    # Proteção automática da Google Play exige minSdk 24 (Android 7)
    t = re.sub(r'minSdkVersion\s*=\s*\d+', 'minSdkVersion = 24', t)
    open(v, 'w', encoding='utf-8').write(t)
b = os.path.join(root, 'build.gradle')
if os.path.exists(b):
    t = open(b, encoding='utf-8').read()
    t = re.sub(r"com\.android\.tools\.build:gradle:8\.7\.\d+", 'com.android.tools.build:gradle:8.10.1', t)
    open(b, 'w', encoding='utf-8').write(t)
print(f'build.gradle: versionCode {code}, versionName {name}, assinatura fixa, API 36' + (', release com chave de envio' if os.environ.get('UPLOAD_KEYSTORE') else ''))
