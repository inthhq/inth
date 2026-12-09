package com.inth.reactnative;

import androidx.annotation.Nullable;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.turbomodule.core.interfaces.TurboModule;

/**
 * Compile-time stand-in for the Codegen-generated {@code NativeInthSpec}.
 *
 * <p>Source of truth is {@code ../../src/specs/NativeInth.ts}. The real class is
 * produced by React Native Codegen in the build that runs Codegen, which for an app
 * is the app build, and this file is the same shape so a library can compile without
 * one. It is packaged nowhere: {@code :inth-spec} is a {@code compileOnly}
 * dependency, so the app's generated class is the only one in a finished APK.
 *
 * <p>Signature rules follow Codegen, as observed from its output rather than guessed:
 * string arguments stay {@code String}, promise returns become a trailing
 * {@link Promise} parameter, synchronous returns get
 * {@code isBlockingSynchronousMethod}, and a TypeScript {@code number} arrives as the
 * primitive {@code double} rather than a boxed {@code Double}. That last one is a
 * Kotlin-visible difference and not a style choice: {@code Double} overrides the boxed
 * parameter and nothing else, so getting it wrong leaves a module that compiles against
 * this file and not against the generated one.
 *
 * <p>Two checks keep this honest.
 * {@code src/specs/__tests__/android-spec-surface.test.ts} generates the spec and
 * compares method names, argument types, return types, the blocking flag, and the
 * module name against what is written here;
 * {@code :inth-react-native}'s {@code InthModuleSurfaceTest} reflects over the compiled
 * bridge. The generator itself runs in the build with
 * {@code ./gradlew -Pinth.spec.source=codegen :inth-spec:assembleRelease}.
 */
public abstract class NativeInthSpec extends ReactContextBaseJavaModule implements TurboModule {
	/** Name the JavaScript side looks this module up by. */
	public static final String NAME = "Inth";

	protected NativeInthSpec(@Nullable ReactApplicationContext reactContext) {
		super(reactContext);
	}

	@Override
	public String getName() {
		return NAME;
	}

	@ReactMethod(isBlockingSynchronousMethod = true)
	public abstract String getBootstrap();

	@ReactMethod(isBlockingSynchronousMethod = true)
	public abstract String getSnapshot();

	@ReactMethod(isBlockingSynchronousMethod = true)
	public abstract String getWebViewConsent();

	@ReactMethod
	public abstract void commit(String intent, Promise promise);

	@ReactMethod
	public abstract void setOverrides(String overrides, Promise promise);

	@ReactMethod
	public abstract void dismissNotice();

	@ReactMethod
	public abstract void registerConsentCategories(String categories);

	@ReactMethod(isBlockingSynchronousMethod = true)
	public abstract String getOptOutState();

	@ReactMethod
	public abstract void optOut(String request, Promise promise);

	@ReactMethod
	public abstract void optIn(String request, Promise promise);

	@ReactMethod(isBlockingSynchronousMethod = true)
	public abstract String has(String target);

	@ReactMethod(isBlockingSynchronousMethod = true)
	public abstract String isIABAllowed(double vendorId, double purposeId, String basis);

	@ReactMethod(isBlockingSynchronousMethod = true)
	public abstract String isAdTechProviderAllowed(double providerId);

	@ReactMethod
	public abstract void setAge(String age, Promise promise);

	@ReactMethod(isBlockingSynchronousMethod = true)
	public abstract String getCodeVendors();

	@ReactMethod
	public abstract void saveCodeVendors(String decisions, Promise promise);

	@ReactMethod
	public abstract void refresh(Promise promise);

	@ReactMethod
	public abstract void identify(String externalId, @Nullable String identityToken, @Nullable String identityProvider, Promise promise);

	@ReactMethod
	public abstract void setIdentityTokenRefresh(String settings);

	@ReactMethod
	public abstract void answerIdentityTokenRefresh(String requestId, @Nullable String token, Promise promise);

	@ReactMethod
	public abstract void logout(Promise promise);

	@ReactMethod
	public abstract void reset(Promise promise);

	@ReactMethod(isBlockingSynchronousMethod = true)
	public abstract String getTrackingAuthorization();

	@ReactMethod
	public abstract void requestTrackingAuthorization(Promise promise);

	@ReactMethod
	public abstract void requestTrackingAuthorizationWithOptions(String options, Promise promise);

	@ReactMethod
	public abstract void presentConsentPrompt(String privacyPolicyURL, Promise promise);
	@ReactMethod
	public abstract void presentPreferences(String privacyPolicyURL, Promise promise);
	@ReactMethod
	public abstract void closeConsentPresenter(String sessionId, Promise promise);
	@ReactMethod
	public abstract void configureAutoPresent(String settings, Promise promise);
	@ReactMethod
	public abstract void setSessionGateState(String state, Promise promise);
	@ReactMethod
	public abstract void clearSessionGateState(Promise promise);
	@ReactMethod
	public abstract void showSessionScreen(String screen, Promise promise);
	@ReactMethod
	public abstract void closeSessionScreen(Promise promise);
	@ReactMethod
	public abstract void answerSessionIntent(String id, String result, Promise promise);


	@ReactMethod
	public abstract void addListener(String eventName);

	@ReactMethod
	public abstract void removeListeners(double count);

}
