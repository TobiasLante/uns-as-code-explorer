package com.unsascode.explorer;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

// Security audit 0.2.14, finding 4 (owner 12.11.2026: "the tablet's secrets go into the Android Keystore"): the secrets the person
// saves on the tablet (broker access key and password, the demo key, the model git token) are sealed here before the WebView stores
// them — AES-256-GCM with a key the Android Keystore makes and keeps (alias uns-explorer-secrets; it never leaves the Keystore, is not
// exportable, not part of a backup or a device transfer; no unlock needed, the app opens its secrets at start). The WebView keeps only
// base64(iv 12 | ciphertext | tag 16). Called from apps/mobile/src/secrets.ts; registered in MainActivity. Nothing is logged.
//   available()        → { ok: true } only when the key seals and opens a probe
//   encrypt({ plain }) → { data: base64(iv | ciphertext | tag) }
//   decrypt({ data })  → { plain }     rejects (DECRYPT_FAILED) what this key did not seal, e.g. the plain values of 0.2.12–0.2.14
@CapacitorPlugin(name = "ExplorerSecrets")
public class SecretsPlugin extends Plugin {

    static final String ALIAS = "uns-explorer-secrets";
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String CIPHER = "AES/GCM/NoPadding";
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;

    /** the app's key in the Android Keystore, made on first use */
    private static synchronized SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance(KEYSTORE);
        store.load(null);
        Key existing = store.getKey(ALIAS, null);
        if (existing instanceof SecretKey) return (SecretKey) existing;
        KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        gen.init(
            new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .setUserAuthenticationRequired(false)
                .build()
        );
        return gen.generateKey();
    }

    /** iv | ciphertext | tag — the Keystore picks the IV (randomized encryption) */
    static byte[] seal(byte[] plain) throws Exception {
        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.ENCRYPT_MODE, key());
        byte[] iv = cipher.getIV();
        if (iv == null || iv.length != IV_BYTES) throw new IllegalStateException("unexpected IV");
        byte[] sealed = cipher.doFinal(plain);
        byte[] out = new byte[IV_BYTES + sealed.length];
        System.arraycopy(iv, 0, out, 0, IV_BYTES);
        System.arraycopy(sealed, 0, out, IV_BYTES, sealed.length);
        return out;
    }

    static byte[] open(byte[] data) throws Exception {
        if (data.length < IV_BYTES + TAG_BITS / 8) throw new IllegalArgumentException("not sealed by this app");
        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(TAG_BITS, data, 0, IV_BYTES));
        return cipher.doFinal(data, IV_BYTES, data.length - IV_BYTES);
    }

    @PluginMethod
    public void available(PluginCall call) {
        boolean ok;
        try {
            byte[] probe = "uns-explorer-probe".getBytes(StandardCharsets.UTF_8);
            ok = Arrays.equals(open(seal(probe)), probe);
        } catch (Exception e) {
            ok = false;
        }
        JSObject result = new JSObject();
        result.put("ok", ok);
        call.resolve(result);
    }

    @PluginMethod
    public void encrypt(PluginCall call) {
        String plain = call.getString("plain");
        if (plain == null) {
            call.reject("plain is missing", "BAD_INPUT");
            return;
        }
        try {
            JSObject result = new JSObject();
            result.put("data", Base64.encodeToString(seal(plain.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP));
            call.resolve(result);
        } catch (Exception e) {
            call.reject("encrypt failed", "ENCRYPT_FAILED");
        }
    }

    @PluginMethod
    public void decrypt(PluginCall call) {
        String data = call.getString("data");
        if (data == null) {
            call.reject("data is missing", "BAD_INPUT");
            return;
        }
        try {
            byte[] plain = open(Base64.decode(data, Base64.NO_WRAP));
            JSObject result = new JSObject();
            result.put("plain", new String(plain, StandardCharsets.UTF_8));
            call.resolve(result);
        } catch (Exception e) {
            call.reject("decrypt failed", "DECRYPT_FAILED");
        }
    }
}
